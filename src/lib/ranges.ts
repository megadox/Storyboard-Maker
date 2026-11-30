/** 막별 장 개수 → 전체 기준 장 번호 범위(1부터). 렌더 중 누적 변수 대신 사용. */
export function chapterRanges(counts: number[]): { from: number; to: number; count: number }[] {
  const out: { from: number; to: number; count: number }[] = [];
  let n = 0;
  for (const count of counts) {
    out.push({ from: n + 1, to: n + count, count });
    n += count;
  }
  return out;
}

export function rangeLabel(r: { from: number; to: number; count: number }, empty = "장 없음") {
  return r.count ? (r.count > 1 ? `${r.from}–${r.to}장` : `${r.from}장`) : empty;
}
