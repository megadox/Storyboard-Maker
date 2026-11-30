import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { ChapterInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { createChapter } from "@/server/repo/entities";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  const p = getProject(id);
  if (!p) throw notFound("프로젝트");
  const b = await body(req, ChapterInput);
  return json({ chapter: createChapter(id, { ...b, structureId: p.selectedStructureId }) }, 201);
});
