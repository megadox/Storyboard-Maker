import { handle, json, notFound, type Ctx } from "@/server/http";
import { cancelRun, getRun } from "@/server/pipeline/events";

export const dynamic = "force-dynamic";

/** 작업 취소 (docs/02 §6.4) */
export const POST = handle(async (_req: Request, ctx: Ctx<"jobId">) => {
  const { jobId } = await ctx.params;
  if (!getRun(jobId)) throw notFound("작업");
  return json({ cancelled: cancelRun(jobId) });
});
