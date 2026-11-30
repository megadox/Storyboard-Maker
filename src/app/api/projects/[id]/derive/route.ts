import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { DeriveInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { startDerive } from "@/server/pipeline/derive";

export const dynamic = "force-dynamic";

/** 이어 만들기: 장 확장 / 후속편 → 새 프로젝트 초안 (docs/02 §7.5) */
export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  return json({ runId: startDerive(id, await body(req, DeriveInput)) }, 202);
});
