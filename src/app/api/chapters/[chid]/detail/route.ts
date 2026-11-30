import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { DetailInput } from "@/server/inputs";
import { getChapter } from "@/server/repo/entities";
import { startDetail } from "@/server/pipeline/detail";

export const dynamic = "force-dynamic";

/** 장 세분화 — 씬 제안 요청 (docs/02 §9.3) */
export const POST = handle(async (req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  const ch = getChapter(chid);
  if (!ch) throw notFound("장");
  return json({ runId: startDetail(ch.projectId, ch.id, await body(req, DetailInput)) }, 202);
});
