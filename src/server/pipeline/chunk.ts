/** 전처리 (A8): 긴 원고를 장 표지 기준으로 나누고 maxLen 단위로 묶는다. */
export const CHUNK_MAX = 12000;
const CHAPTER_MARK = /^(?:\s*(?:제\s*\d+\s*[장화부]|\d+\s*[장화]\b|chapter\s+\d+|#{1,3}\s+\S).*)$/im;

export function splitChunks(text: string, maxLen = CHUNK_MAX): string[] {
  const t = text.replace(/\r\n/g, "\n").trim();
  if (t.length <= maxLen) return t ? [t] : [];
  // 1) 장 표지 또는 빈 줄 2개 이상으로 섹션 분할
  const lines = t.split("\n");
  const sections: string[] = [];
  let cur: string[] = [];
  let blank = 0;
  for (const line of lines) {
    const isMark = CHAPTER_MARK.test(line);
    if ((isMark || blank >= 2) && cur.join("\n").trim()) {
      sections.push(cur.join("\n").trim());
      cur = [];
    }
    blank = line.trim() === "" ? blank + 1 : 0;
    cur.push(line);
  }
  if (cur.join("\n").trim()) sections.push(cur.join("\n").trim());
  // 2) 너무 긴 섹션은 문단 경계에서 자른다
  const pieces: string[] = [];
  for (const s of sections) {
    if (s.length <= maxLen) pieces.push(s);
    else {
      let buf = "";
      for (const para of s.split(/\n(?=\S)|\n\n/)) {
        if ((buf + "\n" + para).length > maxLen && buf) {
          pieces.push(buf.trim());
          buf = "";
        }
        if (para.length > maxLen) {
          for (let i = 0; i < para.length; i += maxLen) pieces.push(para.slice(i, i + maxLen));
        } else buf += (buf ? "\n" : "") + para;
      }
      if (buf.trim()) pieces.push(buf.trim());
    }
  }
  // 3) 작은 조각을 maxLen 까지 합친다
  const chunks: string[] = [];
  let acc = "";
  for (const p of pieces) {
    if (acc && acc.length + p.length + 2 > maxLen) {
      chunks.push(acc);
      acc = "";
    }
    acc += (acc ? "\n\n" : "") + p;
  }
  if (acc) chunks.push(acc);
  return chunks;
}
