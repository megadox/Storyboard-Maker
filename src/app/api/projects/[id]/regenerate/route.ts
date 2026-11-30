import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { RegenerateInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { startRegenerate } from "@/server/pipeline/regenerate";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  return json({ runId: startRegenerate(id, await body(req, RegenerateInput)) }, 202);
});
