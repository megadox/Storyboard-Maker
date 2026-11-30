import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useTempDb } from "./helpers";
import { createProject, deleteProject, getProjectBundle, listProjectSummaries } from "@/server/repo/projects";
import { createChapter, createCharacter, createRelationship, deleteCharacter, listChapters, reorderChapters, updateChapter } from "@/server/repo/entities";
import { getSettings, saveSettings } from "@/server/repo/settings";
import { resolveProvider } from "@/server/ai/call";
import { getKey, maskKey, setKey } from "@/server/ai/env";

let env: ReturnType<typeof useTempDb>;
beforeAll(() => {
  env = useTempDb();
});
afterAll(() => env.cleanup());

describe("리포지토리 (M1)", () => {
  it("CRUD와 cascade 삭제", () => {
    const p = createProject({ title: "테스트" });
    const a = createCharacter(p.id, { name: "가" });
    const b = createCharacter(p.id, { name: "나" });
    createRelationship(p.id, { sourceId: a.id, targetId: b.id, type: "ally" });
    const ch = createChapter(p.id, { actIndex: 0, characterIds: [a.id, b.id], povCharacterId: a.id });
    deleteCharacter(a.id);
    const bundle = getProjectBundle(p.id)!;
    expect(bundle.relationships).toHaveLength(0);
    expect(bundle.chapters.find((c) => c.id === ch.id)!.characterIds).toEqual([b.id]);
    expect(bundle.chapters.find((c) => c.id === ch.id)!.povCharacterId).toBeNull();
    expect(deleteProject(p.id)).toBe(true);
    expect(getProjectBundle(p.id)).toBeNull();
  });

  it("재정렬과 막 간 이동, 순서 정규화", () => {
    const p = createProject({ title: "정렬" });
    const [c1, c2, c3] = [0, 0, 1].map((a, i) => createChapter(p.id, { actIndex: a, title: `장${i + 1}` }));
    reorderChapters(p.id, [
      { id: c3.id, actIndex: 0, orderIndex: 0 },
      { id: c1.id, actIndex: 0, orderIndex: 1 },
      { id: c2.id, actIndex: 1, orderIndex: 0 },
    ]);
    const list = listChapters(p.id);
    expect(list.map((c) => c.title)).toEqual(["장3", "장1", "장2"]);
    expect(list.map((c) => c.orderIndex)).toEqual([0, 1, 0]);
  });

  it("긴장도 0~10 클램프", () => {
    const p = createProject({ title: "긴장" });
    const c = createChapter(p.id, { actIndex: 0 });
    expect(updateChapter(c.id, { tension: 42 })!.tension).toBe(10);
    expect(updateChapter(c.id, { tension: -3 })!.tension).toBe(0);
  });

  it("요약 목록의 단계 표시", () => {
    const p = createProject({ title: "요약" });
    expect(listProjectSummaries().find((s) => s.id === p.id)!.stage).toBe("draft");
  });
});

describe("설정·제공자 해석 (M2)", () => {
  it("단계별 → 프로젝트 → 전역 우선순위", () => {
    const prev = process.env.STORYBOARD_FORCE_PROVIDER;
    delete process.env.STORYBOARD_FORCE_PROVIDER;
    try {
      const s = saveSettings({ ...getSettings(), defaultProvider: "claude-cli", stepProviders: { structure: { provider: "openai", model: "x-model" } } });
      expect(resolveProvider("extract", null, s)).toEqual({ provider: "claude-cli", model: "" });
      expect(resolveProvider("extract", { providerOverride: { provider: "gemini" } }, s)).toEqual({ provider: "gemini", model: "gemini-2.5-flash" });
      expect(resolveProvider("structure", { providerOverride: { provider: "gemini" } }, s)).toEqual({ provider: "openai", model: "x-model" });
    } finally {
      process.env.STORYBOARD_FORCE_PROVIDER = prev;
    }
  });

  it("강제 스위치는 모든 설정보다 우선", () => {
    expect(resolveProvider("extract", { providerOverride: { provider: "gemini" } }).provider).toBe("mock");
  });

  it("CLI 옵션 범위 보정", () => {
    const s = saveSettings({ ...getSettings(), cli: { concurrency: 9, retries: -1, timeoutSec: 5, writeTimeoutSec: 5 } });
    expect(s.cli).toEqual({ concurrency: 2, retries: 0, timeoutSec: 30, writeTimeoutSec: 60 });
    saveSettings({ ...getSettings(), cli: { concurrency: 1, retries: 2, timeoutSec: 180, writeTimeoutSec: 600 } });
  });

  it("API 키는 .env.local 에 저장, 마스킹", () => {
    setKey("openai", "sk-test-1234567890");
    expect(getKey("openai")).toBe("sk-test-1234567890");
    expect(maskKey(getKey("openai"))).toBe("sk-t…7890");
    setKey("openai", "");
    expect(getKey("openai")).toBe("");
  });
});
