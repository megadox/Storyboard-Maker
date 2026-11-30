import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { RelationshipPatch } from "@/server/inputs";
import { updateRelationship, deleteRelationship } from "@/server/repo/entities";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (req: Request, ctx: Ctx<"rid">) => {
  const { rid } = await ctx.params;
  const r = updateRelationship(rid, await body(req, RelationshipPatch));
  if (!r) throw notFound("관계");
  return json({ relationship: r });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"rid">) => {
  const { rid } = await ctx.params;
  if (!deleteRelationship(rid)) throw notFound("관계");
  return json({ ok: true });
});
