import { describe, expect, it } from "vitest";
import { isSceneBreak, normalizeSceneBreaks, splitScenes } from "@/lib/scene-break";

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
});
