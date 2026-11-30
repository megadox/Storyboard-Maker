import { body, handle, json, notFound, badRequest, type Ctx } from "@/server/http";
import { RelationshipInput } from "@/server/inputs";
import { getProject } from "@/server/repo/projects";
import { createRelationship, getCharacter } from "@/server/repo/entities";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const b = await body(req, RelationshipInput);
  const s = getCharacter(b.sourceId);
  const t = getCharacter(b.targetId);
  if (!s || !t || s.projectId !== id || t.projectId !== id) throw badRequest("인물이 이 프로젝트에 없습니다");
  if (s.id === t.id) throw badRequest("자기 자신과는 관계를 만들 수 없습니다");
  return json({ relationship: createRelationship(id, b) }, 201);
});
