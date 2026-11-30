import { body, handle, json, notFound, type Ctx } from "@/server/http";
import { ChapterPatch } from "@/server/inputs";
import { updateChapter, deleteChapter } from "@/server/repo/entities";

export const dynamic = "force-dynamic";

export const PATCH = handle(async (req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  const r = updateChapter(chid, await body(req, ChapterPatch));
  if (!r) throw notFound("장");
  return json({ chapter: r });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  if (!deleteChapter(chid)) throw notFound("장");
  return json({ ok: true });
});
