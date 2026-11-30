import { body, handle, json, type Ctx } from "@/server/http";
import { CharacterRefInput } from "@/server/inputs";
import { setCharacterReference } from "@/server/images";

export const dynamic = "force-dynamic";

/** 대표 이미지 지정·해제 (docs/02 §10.6a) */
export const PUT = handle(async (req: Request, ctx: Ctx<"cid">) => {
  const { cid } = await ctx.params;
  const { assetId } = await body(req, CharacterRefInput);
  return json({ character: setCharacterReference(cid, assetId) });
});
