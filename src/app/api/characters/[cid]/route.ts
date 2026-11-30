import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { CharacterPatch } from "@/server/inputs";
import { updateCharacter, deleteCharacter } from "@/server/repo/entities";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (req: Request, ctx: Ctx<"cid">) => {
  const { cid } = await ctx.params;
  const r = updateCharacter(cid, await body(req, CharacterPatch));
  if (!r) throw notFound("인물");
  return json({ character: r });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"cid">) => {
  const { cid } = await ctx.params;
  if (!deleteCharacter(cid)) throw notFound("인물");
  return json({ ok: true });
});
