import { handle, notFound, badRequest, type Ctx } from "@/server/http";
import { getProjectBundle } from "@/server/repo/projects";
import { getStyle, listProjectManuscripts } from "@/server/repo/manuscripts";
import { toManuscript, toMarkdown } from "@/lib/export";

export const dynamic = "force-dynamic";

/** 내보내기 (F14, F22): ?format=md | json | manuscript-md | manuscript-txt */
export const GET = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  const b = getProjectBundle(id);
  if (!b) throw notFound("프로젝트");
  const format = new URL(req.url).searchParams.get("format") ?? "md";
  const name = encodeURIComponent(b.project.title || "storyboard");
  // filename 은 ASCII 만 허용(헤더 ByteString). 한글 이름은 filename* 에만 둔다.
  const disposition = (ext: string, asciiSuffix = "", suffix = "") => `attachment; filename="storyboard${asciiSuffix}.${ext}"; filename*=UTF-8''${name}${encodeURIComponent(suffix)}.${ext}`;
  if (format === "md") {
    return new Response(toMarkdown(b), { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": disposition("md") } });
  }
  if (format === "json") {
    // 백업 완전성: 원고 전 버전과 문체 설정 포함 (docs/02 §6.6)
    const payload = { exportedAt: new Date().toISOString(), version: 2, ...b, style: getStyle(id), manuscripts: listProjectManuscripts(id) };
    return new Response(JSON.stringify(payload, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": disposition("json") },
    });
  }
  if (format === "manuscript-md" || format === "manuscript-txt") {
    const bodies = new Map(listProjectManuscripts(id).map((m) => [m.id, m.body]));
    const kind = format === "manuscript-md" ? "md" : "txt";
    return new Response(toManuscript(b, bodies, kind), {
      headers: { "Content-Type": `${kind === "md" ? "text/markdown" : "text/plain"}; charset=utf-8`, "Content-Disposition": disposition(kind, "-manuscript", "-원고") },
    });
  }
  throw badRequest("format 은 md, json, manuscript-md, manuscript-txt 중 하나");
});
