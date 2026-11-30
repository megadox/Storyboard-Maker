import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { WriteInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { planWrite, startWrite } from "@/server/pipeline/write";

export const dynamic = "force-dynamic";

/** 집필 계획 미리보기 (전체 집필 확인 대화상자): ?overwrite=1&chapterIds=a,b */
export const GET = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const sp = new URL(req.url).searchParams;
  const chapterIds = sp.get("chapterIds")?.split(",").filter(Boolean);
  return json({ plan: planWrite(id, { overwrite: sp.get("overwrite") === "1", chapterIds }) });
});

/** 집필 시작 (A18, docs/02 §6.4) */
export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const r = startWrite(id, await body(req, WriteInput));
  return json({ jobId: r.runId, runId: r.runId, plan: r.plan }, 202);
});
