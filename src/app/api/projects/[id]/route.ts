import { removeProjectMedia } from "@/server/repo/media";
import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { ProjectPatch } from "@/server/inputs";
import { deleteProject, getProject, getProjectBundle, updateProject } from "@/server/repo/projects";
import { saveStoryInput } from "@/server/pipeline/analyze";
import { activeRun } from "@/server/pipeline/events";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  const bundle = getProjectBundle(id);
  if (!bundle) throw notFound("프로젝트");
  return json({ ...bundle, activeRunId: activeRun(id) });
});

export const PATCH = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const { rawText, ...patch } = await body(req, ProjectPatch);
  const p = updateProject(id, patch);
  if (rawText !== undefined) saveStoryInput(id, rawText);
  return json({ project: p });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!deleteProject(id)) throw notFound("프로젝트");
  removeProjectMedia(id);
  return json({ ok: true });
});
