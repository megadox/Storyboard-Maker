import { body, handle, json } from "@/server/http";
import { ProjectCreate } from "@/server/inputs";
import { createProject, listProjectSummaries } from "@/server/repo/projects";
import { saveStoryInput } from "@/server/pipeline/analyze";

export const dynamic = "force-dynamic";

export const GET = handle(async () => json({ projects: listProjectSummaries() }));

export const POST = handle(async (req: Request) => {
  const b = await body(req, ProjectCreate);
  const p = createProject(b);
  if (b.rawText) saveStoryInput(p.id, b.rawText);
  return json({ project: p }, 201);
});
