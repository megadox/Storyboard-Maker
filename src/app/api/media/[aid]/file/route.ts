import fs from "node:fs";
import { handle, notFound, type Ctx } from "@/server/http";
import { assetFilePath, getAsset } from "@/server/repo/media";

export const dynamic = "force-dynamic";

/** 미디어 파일 본문. 파일 내용은 id 별로 바뀌지 않으므로 오래 캐시한다 */
export const GET = handle(async (_req: Request, ctx: Ctx<"aid">) => {
  const { aid } = await ctx.params;
  const a = getAsset(aid);
  const file = assetFilePath(aid);
  if (!a || !file || !fs.existsSync(/*turbopackIgnore: true*/ file)) throw notFound("파일");
  return new Response(new Uint8Array(fs.readFileSync(/*turbopackIgnore: true*/ file)), {
    headers: { "Content-Type": a.mime, "Cache-Control": "private, max-age=31536000, immutable" },
  });
});
