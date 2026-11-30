import { body, handle, json, type Ctx } from "@/server/http";
import { ManuscriptEditInput } from "@/server/inputs";
import { saveEdit } from "@/server/manuscripts";

export const dynamic = "force-dynamic";

/** 작가 편집 저장 (docs/02 §6.1): baseVersionId 가 현재와 다르면 409 */
export const PUT = handle(async (req: Request, ctx: Ctx<"chid">) => {
  const { chid } = await ctx.params;
  const b = await body(req, ManuscriptEditInput);
  const m = saveEdit(chid, b.body, b.baseVersionId);
  const { body: _omit, ...meta } = m;
  void _omit;
  return json({ manuscript: meta });
});
