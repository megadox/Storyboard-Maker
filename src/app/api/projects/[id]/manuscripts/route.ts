import { handle, json, notFound, type Ctx } from "@/server/http";
import { getProject } from "@/server/repo/projects";
import { manuscriptOverview } from "@/server/manuscripts";

export const dynamic = "force-dynamic";

/** 장별 현재 원고 요약 + 상태(갱신 필요 포함) */
export const GET = handle(async (_req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  return json(manuscriptOverview(id));
});
