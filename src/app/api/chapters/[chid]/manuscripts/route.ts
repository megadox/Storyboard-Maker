import { handle, json, notFound, type Ctx } from "@/server/http";
import { getChapter } from "@/server/repo/entities";
import { listChapterVersions } from "@/server/repo/manuscripts";

export const dynamic = "force-dynamic";

/** 장의 버전 목록(본문 제외, 최신 먼저) */
export const GET = handle(async (_req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  const ch = getChapter(chid);
  if (!ch) throw notFound("장");
  return json({ currentId: ch.currentManuscriptId, versions: listChapterVersions(chid) });
});
