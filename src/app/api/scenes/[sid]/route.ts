import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { SceneInput } from "@/server/inputs";
import { deleteScene, updateScene } from "@/server/repo/scenes";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (req: Request, ctx: Ctx<"sid">) => {
  const { sid } = await ctx.params;
  const r = updateScene(sid, await body(req, SceneInput));
  if (!r) throw notFound("씬");
  return json({ scene: r });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"sid">) => {
  const { sid } = await ctx.params;
  if (!deleteScene(sid)) throw notFound("씬");
  return json({ ok: true });
});
