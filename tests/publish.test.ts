import { describe, expect, it } from "vitest";
import { toPublishedSnapshot } from "@/lib/publish";
import { makeZip } from "@/server/publish/zip";
import type { ProjectBundle } from "@/lib/types";

const FORBIDDEN = ["raw_text", "rawText", "body", "evidence", "prompt", "provider", "psychology", "appearance"];

function bundle(): ProjectBundle {
  const ch = (id: string, actIndex: number, orderIndex: number, title: string) => ({
    id, projectId: "p", structureId: null, actIndex, orderIndex, title, summary: `${title} 요약`, purpose: "목적 비공개", beat: "", tension: 5,
    povCharacterId: null, characterIds: [], origin: "ai" as const, currentManuscriptId: "m1",
  });
  const sc = (id: string, chapterId: string, orderIndex: number) => ({
    id, projectId: "p", chapterId, orderIndex, title: `씬${id}`, summary: `요약${id}`, psychology: "비밀 심리", setting: "", narrative: "",
    expression: "", imageMode: "auto", focus: ["setting"], tension: 3, povCharacterId: null, characterIds: [], origin: "ai" as const,
  });
  return {
    project: { id: "p", title: "작품", genre: "미스터리", targetLength: "장편", tone: "서늘함", logline: "한 줄", selectedStructureId: null, providerOverride: { provider: "openai" }, lineage: null, createdAt: "", updatedAt: "" },
    story: { id: "s", projectId: "p", rawText: "원고 원문 절대 금지", synopsis: "시놉시스", version: 1, createdAt: "" },
    characters: [{ id: "c1", projectId: "p", name: "도윤", aliases: [], role: "protagonist", goal: "g", flaw: "f", arc: "a", description: "사진작가", appearance: "tall", refAssetId: "a9", color: "", origin: "ai", posX: null, posY: null }],
    relationships: [], structures: [], events: [],
    // 순서가 뒤섞인 장: 2막의 장이 먼저 와도 막·순서대로 정렬돼야 한다
    chapters: [ch("k2", 1, 0, "둘째"), ch("k1", 0, 0, "첫째")],
    scenes: [sc("b", "k1", 1), sc("a", "k1", 0), sc("c", "k2", 0)],
    sceneImages: { a: "a1" },
    suggestions: [], stats: { totalDurationMs: 0, providers: ["openai"] }, sourceExists: false, derivatives: [],
  } as unknown as ProjectBundle;
}

describe("toPublishedSnapshot", () => {
  it("공개 필드만 담고 원문·비공개 메모는 뺀다", () => {
    const { snapshot } = toPublishedSnapshot(bundle(), "2026-12-08T00:00:00Z");
    const json = JSON.stringify(snapshot);
    for (const k of FORBIDDEN) expect(json).not.toContain(`"${k}"`);
    expect(json).not.toContain("원고 원문");
    expect(json).not.toContain("비밀 심리");
    expect(json).not.toContain("목적 비공개");
    expect(snapshot.work).toMatchObject({ title: "작품", synopsis: "시놉시스", genre: "미스터리", lengthLabel: "장편", mood: "서늘함" });
  });
  it("장·씬을 순서대로 번호 매기고 선택된 이미지를 참조한다", () => {
    const { snapshot, images } = toPublishedSnapshot(bundle());
    expect(snapshot.chapters.map((c) => c.title)).toEqual(["첫째", "둘째"]);
    expect(snapshot.chapters[0].scenes.map((s) => [s.no, s.title, s.image])).toEqual([[1, "씬a", "images/a1.png"], [2, "씬b", null]]);
    expect(snapshot.characters[0]).toEqual({ name: "도윤", role: expect.any(String), description: "사진작가", image: "images/a9.png" });
    expect(images.map((i) => i.assetId).sort()).toEqual(["a1", "a9"]);
  });
  it("채택된 장 본문만 text 로 담고, 본문이 없는 장은 text 를 생략한다", () => {
    const { snapshot } = toPublishedSnapshot(bundle(), undefined, { k1: "첫 문단\n\n둘째 문단", k2: "   " });
    expect(snapshot.chapters[0].text).toBe("첫 문단\n\n둘째 문단");
    expect("text" in snapshot.chapters[1]).toBe(false);
    expect(JSON.stringify(snapshot)).not.toContain("원고 원문");
  });
});

describe("makeZip", () => {
  it("표준 zip 구조(STORE)로 파일을 그대로 담는다", () => {
    const data = Buffer.from("{\"a\":1}");
    const z = makeZip([{ name: "snapshot.json", data }, { name: "images/한글.png", data: Buffer.from([1, 2, 3]) }]);
    expect(z.readUInt32LE(0)).toBe(0x04034b50);
    const end = z.length - 22;
    expect(z.readUInt32LE(end)).toBe(0x06054b50);
    expect(z.readUInt16LE(end + 10)).toBe(2);
    const nameLen = z.readUInt16LE(26);
    expect(z.subarray(30, 30 + nameLen).toString()).toBe("snapshot.json");
    expect(z.subarray(30 + nameLen, 30 + nameLen + data.length).equals(data)).toBe(true);
  });
});
