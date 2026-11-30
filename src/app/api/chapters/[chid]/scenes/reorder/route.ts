import { badRequest, body, handle, json, notFound, type Ctx } from "@/server/http";
import { SceneReorderInput } from "@/server/inputs";
import { getChapter } from "@/server/repo/entities";
import { reorderScenes } from "@/server/repo/scenes";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  if (!getChapter(chid)) throw notFound("장");
  const r = reorderScenes(chid, (await body(req, SceneReorderInput)).ids);
  if (!r) throw badRequest("ids 는 이 장의 씬 전부여야 합니다");
  return json({ scenes: r });
});
