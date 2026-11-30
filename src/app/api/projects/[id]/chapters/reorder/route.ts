import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { ReorderInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { reorderChapters } from "@/server/repo/entities";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const b = await body(req, ReorderInput);
  return json({ chapters: reorderChapters(id, b.items) });
});
