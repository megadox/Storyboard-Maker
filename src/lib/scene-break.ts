/**
 * 원고 안의 씬 경계 표시. 소설 조판에서 장면 전환에 쓰는 "＊" 한 줄짜리 문단이다.
 * 씬이 N개인 장은 구분선이 N-1개 (첫 씬 앞·본문 끝에는 없음).
 * 웹 공개 사이트(Storyboard-Service src/lib/weave.ts)도 같은 규칙으로 읽는다.
 */
export const SCENE_BREAK = "＊";

/** ＊ / * / ＊＊＊ / * * * 처럼 별표만 있는 줄 */
const BREAK_LINE = /^[ \t]*[＊*✱](?:[ \t]*[＊*✱]){0,2}[ \t]*$/;

export const isSceneBreak = (paragraph: string) => BREAK_LINE.test(paragraph.trim());

/** 본문을 씬 단위 문단 묶음으로 나눈다. 구분선이 없으면 한 덩어리 */
export function splitScenes(body: string): string[][] {
  const out: string[][] = [[]];
  for (const p of body.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
    if (isSceneBreak(p)) out.push([]);
    else out[out.length - 1].push(p);
  }
  return out.filter((seg, i) => seg.length || i > 0);
}

/** 구분선 표기를 SCENE_BREAK 로 통일한다 */
export function normalizeSceneBreaks(body: string): string {
  return body
    .split(/\n\s*\n/)
    .map((p) => (isSceneBreak(p) ? SCENE_BREAK : p.trim()))
    .filter(Boolean)
    .join("\n\n");
}
