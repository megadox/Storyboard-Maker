import { handle, json, notFound, type Ctx } from "@/server/http";
import { getManuscript } from "@/server/repo/manuscripts";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: Ctx<"mid">) => {
  const { mid } = await ctx.params;
  const m = getManuscript(mid);
  if (!m) throw notFound("원고");
  return json({ manuscript: m });
});
