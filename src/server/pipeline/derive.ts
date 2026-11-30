/**
 * 이어 만들기 (A21, docs/02 §7): 장 확장(expand) / 후속편(sequel) → 새 프로젝트 초안.
 * 원작은 읽기만 한다. 새 프로젝트는 LLM 이 성공한 뒤 한 트랜잭션으로 만든다.
 * 분석은 자동으로 시작하지 않는다 — 작가가 스토리 입력 화면에서 초안을 확인한 뒤 시작한다.
 */
import { callStructured } from "../ai/call";
import { derivePrompt } from "../ai/prompts";
import { AiError } from "../ai/types";
import { transaction, uid, now } from "../db";
import { badRequest, conflictError } from "../http";
import { addStory, createProject } from "../repo/projects";
import { createCharacter, createRelationship } from "../repo/entities";
import { defaultTargetChars, getCurrentManuscript, saveStyle } from "../repo/manuscripts";
import { loadProjectWriteData } from "../manuscripts";
import type { DeriveOutputT } from "@/lib/schemas";
import type { DeriveMode, Lineage } from "@/lib/types";
import { buildDeriveContext, type DeriveContext, type DeriveManuscript } from "./derive-context";
import { activeRun, emit, openRun } from "./events";

export interface DeriveInput {
  mode: DeriveMode;
  chapterId?: string | null;
  title?: string;
  targetLength?: string;
  instruction?: string;
}

function loadContext(projectId: string, input: DeriveInput) {
  const data = loadProjectWriteData(projectId);
  if (!data.chapters.length) throw conflictError("장이 없는 프로젝트입니다. 구조를 고르거나 장을 추가한 뒤 이어 만드세요.");
  if (input.mode === "expand" && !data.chapters.some((c) => c.id === input.chapterId)) throw badRequest("확장할 장을 이 프로젝트에서 찾을 수 없습니다");
  const manuscripts = new Map<string, DeriveManuscript>();
  for (const c of data.chapters) {
    const m = c.currentManuscriptId ? getCurrentManuscript(c.id) : null;
    if (m) manuscripts.set(c.id, { body: m.body, summary: m.summary, endState: m.endState });
  }
  const ctx = buildDeriveContext({ ...data, mode: input.mode, chapterId: input.chapterId ?? null, manuscripts });
  return { data, ctx };
}

/** 요청을 검증하고 작업을 시작한다. 검증 실패는 즉시 HTTP 오류로 던진다. */
export function startDerive(projectId: string, input: DeriveInput): string {
  const running = activeRun(projectId, "derive");
  if (running) throw conflictError(`이어 만들기가 이미 진행 중입니다 (작업 ${running})`);
  const loaded = loadContext(projectId, input);
  const runId = uid();
  openRun(runId, projectId, "derive");
  void runDerive(projectId, runId, input, loaded);
  return runId;
}

async function runDerive(projectId: string, runId: string, input: DeriveInput, { data, ctx }: ReturnType<typeof loadContext>) {
  try {
    const source = data.project;
    const targetLength = input.targetLength?.trim() || source.targetLength;
    const label = input.mode === "expand" ? `${ctx.chapterNo}장 확장` : `${ctx.chapterNo}장 이후 후속편`;
    emit(runId, {
      type: "step",
      data: { step: "derive", status: "running", detail: ctx.manuscriptMissing ? `${label} — 원고 없음, 카드 요약 사용` : label },
    });
    const p = derivePrompt(ctx, { targetLength, title: input.title?.trim() ?? "", instruction: input.instruction?.trim() ?? "" });
    const r = await callStructured({ project: source, runId, kind: "derive", step: "derive", ...p, useCache: false });
    const created = persistDerived(data, input, ctx, r.data, targetLength);
    emit(runId, {
      type: "step",
      data: { step: "derive", status: "done", counts: { characters: created.characters, relationships: created.relationships, synopsisChars: Array.from(r.data.synopsis).length } },
    });
    emit(runId, { type: "done", data: { projectId, newProjectId: created.projectId } });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
    emit(runId, { type: "step", data: { step: "derive", status: "failed", detail: err.message } });
    emit(runId, { type: "error", data: { code: err.code, message: err.message, step: "derive" } });
  }
}

/** 새 프로젝트 + 스토리 + 문체 + 이어받은 인물·관계 + 계보 (§7.2, §7.5) */
function persistDerived(data: ReturnType<typeof loadProjectWriteData>, input: DeriveInput, ctx: DeriveContext, out: DeriveOutputT, targetLength: string) {
  const source = data.project;
  return transaction(() => {
    const lineage: Lineage = {
      sourceProjectId: source.id,
      sourceTitle: source.title,
      mode: input.mode,
      chapterId: ctx.chapter.id,
      chapterNo: ctx.chapterNo,
      chapterTitle: ctx.chapter.title,
      createdAt: now(),
    };
    const np = createProject({
      title: (input.title?.trim() || out.title.trim() || `${source.title} ${input.mode === "sequel" ? "후속편" : `${ctx.chapterNo}장 확장`}`).slice(0, 100),
      genre: source.genre,
      targetLength,
      tone: source.tone,
      logline: out.logline,
      providerOverride: source.providerOverride,
      lineage,
    });
    addStory(np.id, out.synopsis);
    saveStyle(np.id, targetLength === source.targetLength ? data.style : { ...data.style, targetCharsPerChapter: defaultTargetChars(targetLength) });

    const updates = new Map(out.characters.map((c) => [c.key, c]));
    const idMap = new Map<string, string>();
    for (const { key, character: c } of ctx.carried) {
      const u = updates.get(key);
      const nc = createCharacter(
        np.id,
        {
          name: c.name,
          aliases: c.aliases,
          role: c.role,
          goal: u?.goal || c.goal,
          flaw: u?.flaw || c.flaw,
          arc: u?.arc || c.arc,
          description: u?.description || c.description,
          color: c.color,
          posX: c.posX,
          posY: c.posY,
        },
        "user",
      );
      idMap.set(c.id, nc.id);
    }
    for (const { rel: r, hidden } of ctx.carriedRelationships) {
      createRelationship(
        np.id,
        {
          sourceId: idMap.get(r.sourceId)!,
          targetId: idMap.get(r.targetId)!,
          type: r.type,
          label: r.label,
          direction: r.direction,
          strength: r.strength,
          note: r.note,
          evidence: r.evidence,
          validFrom: null,
          validTo: null,
          hidden,
        },
        "user",
      );
    }
    return { projectId: np.id, characters: ctx.carried.length, relationships: ctx.carriedRelationships.length };
  });
}
