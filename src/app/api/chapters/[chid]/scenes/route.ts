import { handle, json, notFound, optionalBody, type Ctx } from "@/server/http";
import { SceneInput } from "@/server/inputs";
import { getChapter } from "@/server/repo/entities";
import { addScene, clearChapterScenes, listChapterScenes } from "@/server/repo/scenes";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  if (!getChapter(chid)) throw notFound("장");
  return json({ scenes: listChapterScenes(chid) });
});

/** 씬 추가(끝에, user) */
export const POST = handle(async (req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  const ch = getChapter(chid);
  if (!ch) throw notFound("장");
  return json({ scene: addScene(ch.projectId, ch.id, await optionalBody(req, SceneInput)) }, 201);
});

/** 그 장의 씬 모두 지우기 */
export const DELETE = handle(async (_req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  if (!getChapter(chid)) throw notFound("장");
  return json({ deleted: clearChapterScenes(chid) });
});
