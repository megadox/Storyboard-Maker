/** 문단 단위 차이 (원고 버전 비교, F20). 문단 = 빈 줄로 구분된 덩어리. */
export type DiffPart = { type: "same" | "add" | "del"; text: string };

export const splitParagraphs = (t: string) =>
  t
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

export function diffParagraphs(a: string, b: string): DiffPart[] {
  const x = splitParagraphs(a);
  const y = splitParagraphs(b);
  const n = x.length;
  const m = y.length;
  // LCS 표 (문단 수가 수백 개를 넘지 않는 원고 기준)
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ type: "same", text: x[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ type: "del", text: x[i++] });
    else out.push({ type: "add", text: y[j++] });
  }
  while (i < n) out.push({ type: "del", text: x[i++] });
  while (j < m) out.push({ type: "add", text: y[j++] });
  return out;
}

/** 공백 포함 / 제외 글자 수 */
export function charCounts(t: string) {
  return { withSpaces: Array.from(t).length, withoutSpaces: Array.from(t.replace(/\s/g, "")).length };
}
