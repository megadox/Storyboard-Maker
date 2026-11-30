import { handle, json, notFound, type Ctx } from "@/server/http";
import { getCharacter } from "@/server/repo/entities";
import { listCharacterImages } from "@/server/repo/media";

export const dynamic = "force-dynamic";

/** 대표 후보: 초상 + 이 인물이 나오는 씬의 이미지 */
export const GET = handle(async (_req: Request, ctx: Ctx<"cid">) => {
  const { cid } = await ctx.params;
  if (!getCharacter(cid)) throw notFound("인물");
  return json({ images: listCharacterImages(cid) });
});
