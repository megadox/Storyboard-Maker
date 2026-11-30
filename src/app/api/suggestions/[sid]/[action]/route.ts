import { handle, json, notFound, badRequest, type Ctx } from "@/server/http";
import { adoptSuggestion, getChapter, getSuggestion, setSuggestionStatus, SuggestionTargetMissing } from "@/server/repo/entities";
import { startDetail } from "@/server/pipeline/detail";
import type { DetailPayload } from "@/lib/types";
import { startRegenerate } from "@/server/pipeline/regenerate";

export const dynamic = "force-dynamic";

/** adopt(채택) | dismiss(무시) | retry(다른 안) — F12 */
export const POST = handle(async (_req: Request, ctx: Ctx<"sid" | "action">) => {
  const { sid, action } = await ctx.params;
  const sg = getSuggestion(sid);
  if (!sg) throw notFound("제안");
  if (sg.status !== "pending") throw badRequest("이미 처리된 제안입니다");
  if (action === "adopt") {
    try {
      return json({ suggestion: adoptSuggestion(sid) });
    } catch (e) {
      if (e instanceof SuggestionTargetMissing) throw badRequest(e.message);
      throw e;
    }
  }
  if (action === "dismiss") return json({ suggestion: setSuggestionStatus(sid, "dismissed") });
  if (action === "retry" && sg.kind === "chapter_detail") {
    if (!sg.targetId || !getChapter(sg.targetId)) throw badRequest("제안 대상 장이 지워졌습니다");
    const o = (sg.payload as unknown as DetailPayload).options;
    setSuggestionStatus(sid, "dismissed");
    const runId = startDetail(sg.projectId, sg.targetId, { ...o, instruction: `${o.instruction ? `${o.instruction}\n` : ""}이전 구성("${sg.rationale.slice(0, 120)}")과 다른 방향으로 씬을 나눠 주세요.` });
    return json({ runId }, 202);
  }
  if (action === "retry") {
    const isChar = sg.kind === "character_update";
    const target = sg.targetId ?? (sg.payload.afterChapterId as string | null);
    if (!target) throw badRequest("다시 제안할 대상이 없습니다");
    setSuggestionStatus(sid, "dismissed");
    const runId = startRegenerate(sg.projectId, {
      targetType: isChar ? "character" : "chapter",
      targetIds: [target],
      instruction: `이전 제안("${sg.rationale.slice(0, 120)}")과 다른 방향으로 제안해 주세요.`,
    });
    return json({ runId }, 202);
  }
  throw badRequest("알 수 없는 동작");
});
