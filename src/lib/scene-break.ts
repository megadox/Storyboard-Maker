/**
 * 원고 안의 씬 경계 표시. 소설 조판에서 장면 전환에 쓰는 "＊" 한 줄짜리 문단이다.
 * 씬이 N개인 장은 구분선이 N-1개 (첫 씬 앞·본문 끝에는 없음).
 * 웹 공개 사이트(Storyboard-Service src/lib/weave.ts)도 같은 규칙으로 읽는다.
 */
export const SCENE_BREAK = "＊";

/** ＊ / * / ＊＊＊ / * * * 처럼 별표만 있는 줄 */
const BREAK_LINE = /^[ \t]*[＊*✱](?:[ \t]*[＊*✱]){0,2}[ \t]*$/;

export const isSceneBreak = (paragraph: string) => BREAK_LINE.test(paragraph.trim());

/** 문단 목록. 빈 줄 없이 붙어 있는 구분선도 따로 떼어 낸다 */
function paragraphs(body: string): string[] {
  return body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => (isSceneBreak(line) ? `\n${SCENE_BREAK}\n` : line))
    .join("\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export const countSceneBreaks = (body: string) => paragraphs(body).filter(isSceneBreak).length;

/**
 * AI 가 쓴 본문(또는 파트)의 구분선 검사. 문제가 있으면 재시도 프롬프트에 붙일 메시지를 돌려준다.
 * remaining = 이 장에서 아직 넣어야 할 구분선 수. 마지막 파트는 정확히, 앞 파트는 그 이하여야 한다.
 */
export function sceneBreakIssue(body: string, remaining: number, part: { first: boolean; last: boolean }): string | null {
  const ps = paragraphs(body);
  const n = ps.filter(isSceneBreak).length;
  const rule = `\`${SCENE_BREAK}\` 한 글자만 있는 문단`;
  if (part.last ? n !== remaining : n > remaining) {
    return `씬 구분선 개수 불일치: ${n}개/필요 ${remaining}개${part.last ? "" : " 이하"}. 다음 씬이 시작되는 곳에만 ${rule}을 ${part.last ? "정확히 " : ""}${remaining}개${part.last ? "" : " 이하로"} 넣어 본문 전체를 다시 써 주세요.`;
  }
  const misplaced = (part.first && isSceneBreak(ps[0] ?? "")) || (part.last && isSceneBreak(ps.at(-1) ?? "")) || ps.some((p, i) => i > 0 && isSceneBreak(p) && isSceneBreak(ps[i - 1]));
  return misplaced ? `씬 구분선 위치 오류: ${rule}은 씬과 씬 사이에만 넣습니다. 첫 씬 앞, 본문 끝, 연속된 자리에는 넣지 않습니다.` : null;
}

/**
 * 구간을 바꿔 끼운 본문. 구간 양끝의 빈 줄은 지켜서 앞뒤 구분선이 문장에 붙지 않게 한다.
 */
export function replaceSegment(body: string, start: number, end: number, text: string) {
  const segment = body.slice(start, end);
  const lead = segment.match(/^\s*/)![0];
  const tail = segment.trim() ? segment.match(/\s*$/)![0] : "";
  const core = countSceneBreaks(text) ? normalizeSceneBreaks(text) : text.trim();
  const replacement = lead + core + tail;
  return { replacement, body: body.slice(0, start) + replacement + body.slice(end) };
}

/** 구간 다시 쓰기의 구분선 검사: 바꿔 끼운 뒤에도 장 전체 구분선 수가 그대로여야 한다 */
export function rewriteBreakIssue(body: string, start: number, end: number, text: string): string | null {
  const diff = countSceneBreaks(replaceSegment(body, start, end, text).body) - countSceneBreaks(body);
  if (diff === 0) return null;
  const need = countSceneBreaks(body.slice(start, end));
  return `씬 구분선 개수 불일치: ${need + diff}개/필요 ${need}개. ${need ? `\`${SCENE_BREAK}\` 한 글자만 있는 문단을 원래 흐름 위치에 정확히 ${need}개 남겨` : `\`${SCENE_BREAK}\` 문단을 넣지 말고`} 구간을 다시 써 주세요.`;
}

/** 본문을 씬 단위 문단 묶음으로 나눈다. 구분선이 없으면 한 덩어리 */
export function splitScenes(body: string): string[][] {
  const out: string[][] = [[]];
  for (const p of paragraphs(body)) {
    if (isSceneBreak(p)) out.push([]);
    else out[out.length - 1].push(p);
  }
  return out.filter((seg, i) => seg.length || i > 0);
}

/** 구분선 표기를 SCENE_BREAK 로 통일한다 */
export function normalizeSceneBreaks(body: string): string {
  return paragraphs(body).join("\n\n");
}
