import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { StyleInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { getStyle, saveStyle } from "@/server/repo/manuscripts";

export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  return json({ style: getStyle(id) });
});

export const PUT = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  return json({ style: saveStyle(id, await body(req, StyleInput)) });
});
