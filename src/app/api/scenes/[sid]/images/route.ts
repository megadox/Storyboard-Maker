import { handle, json, notFound, type Ctx } from "@/server/http";
import { getScene } from "@/server/repo/scenes";
import { listSceneImages } from "@/server/repo/media";
import { generateSceneImage } from "@/server/images";

export const dynamic = "force-dynamic";
/** 이미지 1장에 약 1분 (docs/02 §10.2) */
export const maxDuration = 900;

/** 씬 이미지 목록 (최신순) */
export const GET = handle(async (_req: Request, ctx: Ctx<"sid">) => {
  const { sid } = await ctx.params;
  if (!getScene(sid)) throw notFound("씬");
  return json({ images: listSceneImages(sid) });
});

/** 씬 이미지 생성 (동기). 새 이미지가 선택된다 */
export const POST = handle(async (req: Request, ctx: Ctx<"sid">) => {
  const { sid } = await ctx.params;
  return json({ image: await generateSceneImage(sid, req.signal) }, 201);
});
