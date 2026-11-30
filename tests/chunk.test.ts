import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { splitChunks } from "@/server/pipeline/chunk";

describe("splitChunks", () => {
  it("짧은 글은 1청크", () => expect(splitChunks("짧은 이야기")).toEqual(["짧은 이야기"]));
  it("빈 글은 0청크", () => expect(splitChunks("  ")).toEqual([]));
  it("긴 원고는 장 표지 기준으로 나뉘고 각 청크는 최대 길이 이하", () => {
    const text = fs.readFileSync("fixtures/stories/03-long-draft.txt", "utf8");
    const chunks = splitChunks(text, 6000);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(6000);
    expect(chunks.join("").replace(/\s/g, "").length).toBe(text.replace(/\s/g, "").length);
    expect(chunks[0].startsWith("제1장")).toBe(true);
  });
  it("표지 없는 거대 문단도 자른다", () => {
    const chunks = splitChunks("가".repeat(25000), 10000);
    expect(chunks.every((c) => c.length <= 10000)).toBe(true);
    expect(chunks.join("").length).toBe(25000);
  });
});
