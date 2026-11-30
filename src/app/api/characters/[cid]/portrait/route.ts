import { handle, json, type Ctx } from "@/server/http";
import { generateCharacterPortrait } from "@/server/images";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

/** 인물 초상 생성 (docs/02 §10.6a). 대표가 없으면 대표로 지정 */
export const POST = handle(async (req: Request, ctx: Ctx<"cid">) => {
  const { cid } = await ctx.params;
  return json({ image: await generateCharacterPortrait(cid, req.signal) }, 201);
});
