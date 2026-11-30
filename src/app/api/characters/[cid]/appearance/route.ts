import { handle, json, type Ctx } from "@/server/http";
import { generateAppearance } from "@/server/images";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 인물 외형 자동 작성 (docs/02 §10.6b): 이름·역할·설명 → 외형 시트를 저장 */
export const POST = handle(async (req: Request, ctx: Ctx<"cid">) => {
  const { cid } = await ctx.params;
  return json({ character: await generateAppearance(cid, req.signal) });
});
