import { handle, notFound, type Ctx } from "@/server/http";
import { getProjectBundle } from "@/server/repo/projects";
import { buildWebBundle } from "@/server/publish/bundle";

export const dynamic = "force-dynamic";

/** 웹 공개용 내보내기 (docs/05 §7-2): 공개 필드 + 선택된 씬 이미지·인물 대표 이미지를 .sbpub.zip 으로 */
export const GET = handle(async (_req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  const b = getProjectBundle(id);
  if (!b) throw notFound("프로젝트");
  const { zip, missing } = buildWebBundle(b);
  const name = encodeURIComponent(b.project.title || "storyboard");
  const day = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="storyboard-${day}.sbpub.zip"; filename*=UTF-8''${name}-${day}.sbpub.zip`,
      "X-Missing-Images": String(missing),
    },
  });
});
