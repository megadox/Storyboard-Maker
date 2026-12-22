import { describe, expect, it } from "vitest";
import { countSceneBreaks, isSceneBreak, normalizeSceneBreaks, sceneBreakIssue, splitScenes } from "@/lib/scene-break";

describe("씬 구분선", () => {
  it("별표만 있는 문단을 구분선으로 본다", () => {
    for (const x of ["＊", "*", "* * *", "＊＊＊", " ✱ "]) expect(isSceneBreak(x)).toBe(true);
    for (const x of ["*강조*", "별 ＊ 하나", ""]) expect(isSceneBreak(x)).toBe(false);
  });
  it("본문을 씬 단위로 나누고 표기를 통일한다", () => {
    const body = "가\n\n나\n\n* * *\n\n다\n\n＊\n\n라";
    expect(splitScenes(body)).toEqual([["가", "나"], ["다"], ["라"]]);
    expect(normalizeSceneBreaks(body)).toBe("가\n\n나\n\n＊\n\n다\n\n＊\n\n라");
    expect(splitScenes("가\n\n나")).toEqual([["가", "나"]]);
  });
  it("빈 줄 없이 붙은 구분선도 센다", () => {
    expect(countSceneBreaks("가\n＊\n나")).toBe(1);
    expect(normalizeSceneBreaks("가\n＊\n나")).toBe("가\n\n＊\n\n나");
  });
  it("개수·위치가 틀리면 메시지를 돌려준다", () => {
    const only = { first: true, last: true };
    expect(sceneBreakIssue("가\n\n＊\n\n나", 1, only)).toBeNull();
    expect(sceneBreakIssue("가\n\n나", 1, only)).toContain("0개/필요 1개");
    expect(sceneBreakIssue("＊\n\n가", 1, only)).toContain("위치 오류");
    expect(sceneBreakIssue("가\n\n＊", 1, only)).toContain("위치 오류");
    expect(sceneBreakIssue("가\n\n＊\n\n＊\n\n나", 2, only)).toContain("위치 오류");
    // 앞 파트는 모자라도 되고 넘치면 안 된다. 뒤 파트는 새 씬으로 시작할 수 있다
    expect(sceneBreakIssue("가", 2, { first: true, last: false })).toBeNull();
    expect(sceneBreakIssue("가\n\n＊\n\n나", 0, { first: true, last: false })).toContain("이하");
    expect(sceneBreakIssue("＊\n\n가", 1, { first: false, last: true })).toBeNull();
  });
});
