import { handle, json, notFound, type Ctx } from "@/server/http";
import { getProjectBundle } from "@/server/repo/projects";
import { checkConsistency } from "@/lib/consistency";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  const b = getProjectBundle(id);
  if (!b) throw notFound("프로젝트");
  const structure = b.structures.find((s) => s.id === b.project.selectedStructureId) ?? null;
  return json({ issues: checkConsistency({ characters: b.characters, relationships: b.relationships, chapters: b.chapters, structure }) });
});
