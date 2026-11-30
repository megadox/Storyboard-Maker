import { handle, json, badRequest } from "@/server/http";

export const dynamic = "force-dynamic";
const MAX = 5 * 1024 * 1024;

/** .txt / .docx → 텍스트 (I4) */
export const POST = handle(async (req: Request) => {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw badRequest("파일이 필요합니다");
  if (file.size > MAX) throw badRequest("파일은 최대 5MB까지 올릴 수 있습니다");
  const name = file.name.toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());
  let text: string;
  if (name.endsWith(".txt") || name.endsWith(".md")) text = buf.toString("utf8").replace(/^\uFEFF/, "");
  else if (name.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } else throw badRequest(".txt 또는 .docx 파일만 지원합니다");
  return json({ text: text.replace(/\r\n/g, "\n").trim(), name: file.name });
});
