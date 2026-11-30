import { badRequest, handle, json, type Ctx } from "@/server/http";
import { deviationsToSuggestion, makeCurrent } from "@/server/manuscripts";
import { resummarize } from "@/server/pipeline/write";

export const dynamic = "force-dynamic";

/** current: 현재 원고로 지정 · summarize: 요약 다시 만들기 · to-suggestion: 카드 반영 제안 */
export const POST = handle(async (_req: Request, ctx: Ctx<"mid" | "action">) => {
  const { mid, action } = await ctx.params;
  if (action === "current") {
    const m = makeCurrent(mid);
    return json({ ok: true, chapterId: m.chapterId });
  }
  if (action === "summarize") return json({ manuscript: await resummarize(mid) });
  if (action === "to-suggestion") return json({ suggestion: deviationsToSuggestion(mid) });
  throw badRequest("알 수 없는 동작");
});
