import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { MediaPatch } from "@/server/inputs";
import { deleteAsset, selectAsset } from "@/server/repo/media";

export const dynamic = "force-dynamic";

/** 후보 선택 */
export const PATCH = handle(async (req: Request, ctx: Ctx<"aid">) => {
  const { aid } = await ctx.params;
  await body(req, MediaPatch);
  const a = selectAsset(aid);
  if (!a) throw notFound("이미지");
  return json({ image: a });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"aid">) => {
  const { aid } = await ctx.params;
  if (!deleteAsset(aid)) throw notFound("이미지");
  return json({ ok: true });
});
