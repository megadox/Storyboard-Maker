import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { MoreStructuresInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { startMoreStructures } from "@/server/pipeline/analyze";

export const dynamic = "force-dynamic";

/** 다른 구조 더 보기 (F4) */
export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const b = await body(req, MoreStructuresInput);
  return json({ runId: startMoreStructures(id, b.template ?? null) }, 202);
});
