/**
 * 장 세분화 — 씬 (A28, docs/02 §9). 장 하나 + 옵션 → chapter_detail 제안(pending).
 * 보드는 채택 전까지 바뀌지 않는다. 변경 한도(§9.2)는 프롬프트 지시와 별도로 여기서 강제한다.
 */
import { callStructured } from "../ai/call";
import { detailPrompt } from "../ai/prompts";
import { AiError } from "../ai/types";
import { transaction, uid } from "../db";
import { getProject } from "../repo/projects";
import { createSuggestion, listChapters, listCharacters, listEvents, listRelationships, listSuggestions, setSuggestionStatus } from "../repo/entities";
import { listChapterScenes } from "../repo/scenes";
import { getCurrentManuscript } from "../repo/manuscripts";
import { emit, openRun } from "./events";
import { badRequest } from "../http";
import { isSecretAt, isValidAt } from "./write-context";
import { REL_LABEL, ROLE_LABEL } from "@/lib/labels";
import type { DetailOutputT } from "@/lib/schemas";
import type { Chapter, DetailOptions, DetailPayload } from "@/lib/types";

const LIMITS = {
  minimal: { chapter: 1, scene: 2, keepBeat: true },
  some: { chapter: 2, scene: 3, keepBeat: false },
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round = (v: number) => Math.round(v * 10) / 10;

/** LLM 출력에 변경 한도·씬 수·인물 ID 규칙을 적용해 제안 payload 를 만든다 (순수 함수). */
export function applyDetailLimits(chapter: Pick<Chapter, "beat" | "purpose" | "tension">, out: DetailOutputT, options: DetailOptions, characterIds: Set<string>, replaces = 0): DetailPayload {
  const lim = LIMITS[options.change];
  const t0 = chapter.tension;
  const tension = round(clamp(clamp(out.chapter.tension, t0 - lim.chapter, t0 + lim.chapter), 0, 10));
  const beat = lim.keepBeat ? chapter.beat : out.chapter.beat.trim() || chapter.beat;
  const purpose = lim.keepBeat ? chapter.purpose : out.chapter.purpose.trim() || chapter.purpose;
  const list = options.sceneCount ? out.scenes.slice(0, options.sceneCount) : out.scenes;
  const scenes = list.map((s) => ({
    title: s.title.trim(),
    summary: s.summary.trim(),
    psychology: s.psychology.trim(),
    setting: s.setting.trim(),
    narrative: s.narrative.trim(),
    focus: [...new Set(s.focus)],
    tension: round(clamp(clamp(s.tension, tension - lim.scene, tension + lim.scene), 0, 10)),
    povCharacterId: s.povCharacterId && characterIds.has(s.povCharacterId) ? s.povCharacterId : null,
    characterIds: [...new Set(s.characterIds.filter((id) => characterIds.has(id)))],
  }));
  return { options, chapter: { beat, purpose, tension }, before: { beat: chapter.beat, purpose: chapter.purpose, tension: t0 }, scenes, replaces };
}

/** 원고 기준 세분화 때 프롬프트에 넣는 본문 상한(자). 넘으면 앞부분 + 끝부분 */
export const MANUSCRIPT_MAX = 24000;

export function clipManuscript(body: string, max = MANUSCRIPT_MAX): string {
  const t = body.trim();
  if (t.length <= max) return t;
  const head = Math.floor(max * 0.75);
  return `${t.slice(0, head)}\n\n[… 중간 ${t.length - max}자 생략 …]\n\n${t.slice(t.length - (max - head))}`;
}

export function startDetail(projectId: string, chapterId: string, options: DetailOptions): string {
  if (options.source === "manuscript" && !getCurrentManuscript(chapterId)?.body.trim()) throw badRequest("이 장에는 원고가 없습니다. 원고를 쓴 뒤 원고에서 씬을 나눌 수 있습니다");
  const runId = uid();
  openRun(runId, projectId, "detail");
  void runDetail(projectId, runId, chapterId, options);
  return runId;
}

export async function runDetail(projectId: string, runId: string, chapterId: string, options: DetailOptions) {
  try {
    const project = getProject(projectId);
    if (!project) throw new AiError("INTERNAL", "프로젝트가 없습니다");
    const chapters = listChapters(projectId);
    const idx = chapters.findIndex((c) => c.id === chapterId);
    if (idx < 0) throw new AiError("INTERNAL", "장을 찾을 수 없습니다");
    const ch = chapters[idx];
    const k = idx + 1;
    const characters = listCharacters(projectId);
    const byId = new Map(characters.map((c) => [c.id, c]));
    const castIds = [...new Set([...(ch.povCharacterId ? [ch.povCharacterId] : []), ...ch.characterIds])].filter((id) => byId.has(id));
    const castSet = new Set(castIds);
    const cast = castIds
      .map((id) => {
        const c = byId.get(id)!;
        return `- [ID ${c.id}] ${c.name} (${ROLE_LABEL[c.role]}) 목표: ${c.goal || "-"} / 결핍: ${c.flaw || "-"} / 아크: ${c.arc || "-"}`;
      })
      .join("\n");
    const relations = listRelationships(projectId)
      .filter((r) => castSet.has(r.sourceId) && castSet.has(r.targetId) && (isValidAt(r, k) || isSecretAt(r, k)))
      .map((r) => `- ${byId.get(r.sourceId)!.name} ${r.direction === "one" ? "→" : "↔"} ${byId.get(r.targetId)!.name}: ${r.label || REL_LABEL[r.type]}${isSecretAt(r, k) ? " [아직 드러나지 않음 — 암시만]" : ""}`)
      .join("\n");
    const evs = listEvents(projectId).filter((e) => e.chapterId === ch.id);
    const card = [
      `${k}장 「${ch.title}」 (막 ${ch.actIndex + 1})`,
      `요약: ${ch.summary || "(없음)"}`,
      `비트: ${ch.beat || "-"} / 목적: ${ch.purpose || "-"} / 긴장도: ${ch.tension}`,
      `시점 인물: ${ch.povCharacterId ? (byId.get(ch.povCharacterId)?.name ?? "-") : "-"}`,
      evs.length ? `배정 사건:\n${evs.map((e) => `- ${e.title}: ${e.summary}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const outline = chapters.map((c, i) => `${i + 1}장 ${c.title}${c.summary ? ` — ${c.summary.split("\n")[0]}` : ""}`).join("\n");
    const prevC = chapters[idx - 1];
    const nextC = chapters[idx + 1];
    const ms = ch.currentManuscriptId ? getCurrentManuscript(ch.id) : null;
    const existing = listChapterScenes(ch.id).length;

    emit(runId, { type: "step", data: { step: "detail", status: "running" } });
    const p = detailPrompt({
      meta: project,
      outline,
      chapterNo: k,
      card,
      prev: prevC ? `${k - 1}장 ${prevC.title} — ${prevC.summary}` : null,
      next: nextC ? `${k + 1}장 ${nextC.title} — ${nextC.summary}` : null,
      cast,
      relations,
      manuscriptSummary: ms?.summary || null,
      manuscript: options.source === "manuscript" && ms?.body.trim() ? clipManuscript(ms.body) : null,
      existingScenes: existing,
      focus: options.focus,
      sceneCount: options.sceneCount,
      change: options.change,
      instruction: options.instruction,
    });
    const r = await callStructured({ project, runId, kind: "detail", step: "detail", ...p, useCache: false });

    const sg = transaction(() => {
      for (const old of listSuggestions(projectId, "pending")) if (old.kind === "chapter_detail" && old.targetId === ch.id) setSuggestionStatus(old.id, "dismissed");
      const payload = applyDetailLimits(ch, r.data, options, new Set(characters.map((c) => c.id)), existing);
      return createSuggestion(projectId, { kind: "chapter_detail", targetId: ch.id, payload: payload as unknown as Record<string, unknown>, rationale: r.data.rationale });
    });
    emit(runId, { type: "step", data: { step: "detail", status: "done", counts: { scenes: (sg.payload as unknown as DetailPayload).scenes.length } } });
    emit(runId, { type: "done", data: { projectId, chapterId: ch.id, suggestionId: sg.id } });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
    emit(runId, { type: "step", data: { step: "detail", status: "failed", detail: err.message } });
    emit(runId, { type: "error", data: { code: err.code, message: err.message, step: "detail" } });
  }
}
