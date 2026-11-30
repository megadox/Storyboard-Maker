import { body, handle, json, type Ctx } from "@/server/http";
import { RewriteRangeInput } from "@/server/inputs";
import { startRewrite } from "@/server/pipeline/write";

export const dynamic = "force-dynamic";

/** 선택 구간 다시 쓰기 (A19) → 새 버전(현재 원고는 그대로) */
export const POST = handle(async (req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  return json(startRewrite(chid, await body(req, RewriteRangeInput)), 202);
});
