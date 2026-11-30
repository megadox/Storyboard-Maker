/** 부분 재생성 (A14): 선택한 장/인물 + 지시문 → Suggestion(pending). 보드는 채택 전까지 바뀌지 않는다. */
import { callStructured } from "../ai/call";
import { regeneratePrompt } from "../ai/prompts";
import { AiError } from "../ai/types";
import { transaction, uid } from "../db";
import { getProject } from "../repo/projects";
import { createSuggestion, listChapters, listCharacters } from "../repo/entities";
import { emit, openRun } from "./events";
import { ROLE_LABEL } from "@/lib/labels";

export interface RegenerateInput {
  targetType: "chapter" | "character";
  targetIds: string[];
  instruction: string;
}

export function startRegenerate(projectId: string, input: RegenerateInput): string {
  const runId = uid();
  openRun(runId, projectId, "regenerate");
  void runRegenerate(projectId, runId, input);
  return runId;
}

export async function runRegenerate(projectId: string, runId: string, input: RegenerateInput) {
  try {
    const project = getProject(projectId);
    if (!project) throw new AiError("INTERNAL", "프로젝트가 없습니다");
    const chapters = listChapters(projectId);
    const characters = listCharacters(projectId);
    const nameOf = new Map(characters.map((c) => [c.id, c.name]));
    const outline = chapters
      .map((c, i) => `${i + 1}장 [ID ${c.id}] (막 ${c.actIndex + 1}, ${c.beat || "-"}, 긴장도 ${c.tension}) ${c.title}: ${c.summary} / 등장: ${c.characterIds.map((id) => nameOf.get(id)).filter(Boolean).join(", ")}`)
      .join("\n");
    const charText = characters.map((c) => `- [ID ${c.id}] ${c.name} (${ROLE_LABEL[c.role]}) 목표: ${c.goal} / 결핍: ${c.flaw} / 아크: ${c.arc}`).join("\n");
    const targets =
      input.targetType === "chapter"
        ? chapters.filter((c) => input.targetIds.includes(c.id)).map((c) => ({ id: c.id, text: `${c.title}: ${c.summary} (비트 ${c.beat}, 목적 ${c.purpose}, 긴장도 ${c.tension})` }))
        : characters.filter((c) => input.targetIds.includes(c.id)).map((c) => ({ id: c.id, text: `${c.name}: 목표 ${c.goal} / 결핍 ${c.flaw} / 아크 ${c.arc} / ${c.description}` }));
    if (!targets.length) throw new AiError("INTERNAL", "재생성할 대상을 찾지 못했습니다");

    emit(runId, { type: "step", data: { step: "regenerate", status: "running" } });
    const p = regeneratePrompt({ meta: project, outline, characters: charText, targetType: input.targetType, targets, instruction: input.instruction });
    const r = await callStructured({ project, runId, kind: "regenerate", step: "regenerate", ...p, useCache: false });

    const chapterIds = new Set(chapters.map((c) => c.id));
    const charIds = new Set(characters.map((c) => c.id));
    const created = transaction(() =>
      r.data.suggestions
        .map((s) => {
          if (s.kind === "chapter_add" && s.chapter) {
            const after = s.afterChapterId && chapterIds.has(s.afterChapterId) ? s.afterChapterId : (targets.at(-1)?.id ?? null);
            return createSuggestion(projectId, { kind: "chapter_add", targetId: null, payload: { afterChapterId: input.targetType === "chapter" ? after : null, chapter: s.chapter, evidence: s.evidence }, rationale: s.rationale });
          }
          if (s.kind === "chapter_update" && s.chapter) {
            const tid = s.targetId && chapterIds.has(s.targetId) ? s.targetId : input.targetType === "chapter" ? targets[0].id : null;
            if (!tid) return null;
            return createSuggestion(projectId, { kind: "chapter_update", targetId: tid, payload: { chapter: s.chapter, evidence: s.evidence }, rationale: s.rationale });
          }
          if (s.kind === "character_update" && s.character) {
            const tid = s.targetId && charIds.has(s.targetId) ? s.targetId : input.targetType === "character" ? targets[0].id : null;
            if (!tid) return null;
            return createSuggestion(projectId, { kind: "character_update", targetId: tid, payload: { character: s.character, evidence: s.evidence }, rationale: s.rationale });
          }
          return null;
        })
        .filter(Boolean),
    );
    emit(runId, { type: "step", data: { step: "regenerate", status: "done", counts: { suggestions: created.length } } });
    emit(runId, { type: "done", data: { projectId, summary: { suggestions: created.length } } });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
    emit(runId, { type: "step", data: { step: "regenerate", status: "failed", detail: err.message } });
    emit(runId, { type: "error", data: { code: err.code, message: err.message, step: "regenerate" } });
  }
}
