/** 장 세분화 — 씬 (docs/02 §9.6 AC) — mock 제공자, 임시 DB */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useTempDb, waitForRun } from "./helpers";
import { createProject, getProjectBundle } from "@/server/repo/projects";
import { adoptSuggestion, createChapter, createCharacter, deleteChapter, getChapter, getSuggestion, listSuggestions, reorderChapters, SuggestionTargetMissing } from "@/server/repo/entities";
import { addScene, clearChapterScenes, deleteScene, listChapterScenes, reorderScenes, updateScene } from "@/server/repo/scenes";
import { startDetail, applyDetailLimits, clipManuscript, MANUSCRIPT_MAX } from "@/server/pipeline/detail";
import { createManuscript } from "@/server/repo/manuscripts";
import { mockProvider } from "@/server/ai/providers/mock";
import { listRunJobs } from "@/server/repo/jobs";
import { buildWriteContext } from "@/server/pipeline/write-context";
import { loadProjectWriteData } from "@/server/manuscripts";
import { mockFixture } from "@/server/ai/providers/mock";
import { DetailOutput } from "@/lib/schemas";
import type { RunEvent } from "@/server/pipeline/events";
import type { DetailOptions, DetailPayload } from "@/lib/types";

let env: ReturnType<typeof useTempDb>;
beforeAll(() => {
  env = useTempDb();
});
afterAll(() => env.cleanup());
afterEach(() => {
  for (const k of ["MOCK_FAIL_STEP", "MOCK_FAIL_MATCH", "MOCK_FAIL_ALWAYS"]) delete process.env[k];
});

const opts = (o: Partial<DetailOptions> = {}): DetailOptions => ({ focus: ["psychology", "setting", "narrative"], sceneCount: null, change: "minimal", instruction: "", ...o });
const fixture = DetailOutput.parse(mockFixture("detail"));

let seq = 0;
function setup() {
  seq++;
  const p = createProject({ title: `세분화 ${seq}`, genre: "판타지", targetLength: "단편", tone: "", providerOverride: { provider: "mock" } });
  const a = createCharacter(p.id, { name: "서하", role: "protagonist" });
  const b = createCharacter(p.id, { name: "이건", role: "ally" });
  const ch1 = createChapter(p.id, { actIndex: 0, title: "달빛 아래", summary: "서하가 문양을 목격한다", beat: "촉발 사건", purpose: "사건 제시", tension: 4, povCharacterId: a.id, characterIds: [a.id, b.id] });
  const ch2 = createChapter(p.id, { actIndex: 0, title: "궁의 소문", summary: "소문이 돈다", beat: "설정", purpose: "세계", tension: 3, characterIds: [a.id] });
  return { p, a, b, ch1, ch2 };
}

async function detail(projectId: string, chapterId: string, o: Partial<DetailOptions> = {}) {
  const runId = startDetail(projectId, chapterId, opts(o));
  const history = await waitForRun(runId);
  const done = history.find((e) => e.type === "done") as Extract<RunEvent, { type: "done" }> | undefined;
  return { runId, history, suggestionId: done?.data.suggestionId ?? null };
}

describe("장 세분화 (02 §9.6)", () => {
  it("AC1: 제안만 만들고, 채택하면 씬이 생기며 장 구조는 그대로", async () => {
    const { p, a, b, ch1 } = setup();
    const r = await detail(p.id, ch1.id);
    expect(r.suggestionId).toBeTruthy();
    const sg = getSuggestion(r.suggestionId!)!;
    expect(sg.kind).toBe("chapter_detail");
    expect(sg.targetId).toBe(ch1.id);
    expect(listChapterScenes(ch1.id)).toHaveLength(0);
    expect(getChapter(ch1.id)!.tension).toBe(4);

    adoptSuggestion(sg.id);
    const scenes = listChapterScenes(ch1.id);
    expect(scenes).toHaveLength(fixture.scenes.length);
    expect(scenes.map((s) => s.orderIndex)).toEqual([0, 1, 2]);
    expect(scenes.every((s) => s.origin === "ai")).toBe(true);
    // 인물 ID 치환(mock) — 첫 씬 시점 = 장의 시점 인물
    expect(scenes[0].povCharacterId).toBe(a.id);
    expect(scenes[1].characterIds).toEqual([a.id, b.id]);
    const after = getChapter(ch1.id)!;
    expect([after.title, after.summary, after.actIndex, after.povCharacterId, after.characterIds]).toEqual([ch1.title, ch1.summary, ch1.actIndex, ch1.povCharacterId, ch1.characterIds]);
    expect(getProjectBundle(p.id)!.scenes).toHaveLength(3);
  });

  it("AC2: minimal 은 비트·목적 유지, 긴장도 ±1, 씬 ±2 / some 은 비트·목적 변경, 긴장도 ±2", async () => {
    const { p, ch1, ch2 } = setup();
    const r = await detail(p.id, ch1.id, { change: "minimal" });
    adoptSuggestion(r.suggestionId!);
    const c = getChapter(ch1.id)!;
    expect(c.beat).toBe("촉발 사건");
    expect(c.purpose).toBe("사건 제시");
    expect(Math.abs(c.tension - 4)).toBeLessThanOrEqual(1);
    for (const s of listChapterScenes(ch1.id)) expect(Math.abs(s.tension - c.tension)).toBeLessThanOrEqual(2);

    const r2 = await detail(p.id, ch2.id, { change: "some" });
    adoptSuggestion(r2.suggestionId!);
    const c2 = getChapter(ch2.id)!;
    expect(c2.beat).toBe(fixture.chapter.beat);
    expect(c2.purpose).toBe(fixture.chapter.purpose);
    expect(Math.abs(c2.tension - 3)).toBeLessThanOrEqual(2);
    for (const s of listChapterScenes(ch2.id)) expect(Math.abs(s.tension - c2.tension)).toBeLessThanOrEqual(3);
  });

  it("AC3: sceneCount 초과분은 버리고, 모르는 인물 ID는 뺀다 (순수 함수)", () => {
    const d = applyDetailLimits({ beat: "b", purpose: "p", tension: 5 }, fixture, opts({ sceneCount: 2 }), new Set(["x"]));
    expect(d.scenes).toHaveLength(2);
    for (const s of d.scenes) {
      expect(s.characterIds.every((id) => id === "x")).toBe(true);
      expect(s.povCharacterId).toBeNull();
    }
    expect(d.before).toEqual({ beat: "b", purpose: "p", tension: 5 });
  });

  it("AC4: 다시 세분화하면 이전 pending 은 dismissed, 채택 시 기존 씬 대체", async () => {
    const { p, ch1 } = setup();
    const first = await detail(p.id, ch1.id);
    const second = await detail(p.id, ch1.id, { sceneCount: 2 });
    expect(getSuggestion(first.suggestionId!)!.status).toBe("dismissed");
    expect(listSuggestions(p.id, "pending").filter((s) => s.kind === "chapter_detail")).toHaveLength(1);

    addScene(p.id, ch1.id, { title: "작가가 쓴 씬" });
    const sg = getSuggestion(second.suggestionId!)!;
    expect(sg.payload.replaces).toBe(0); // 요청 시점엔 씬이 없었다
    adoptSuggestion(sg.id);
    const scenes = listChapterScenes(ch1.id);
    expect(scenes).toHaveLength(2);
    expect(scenes.some((s) => s.title === "작가가 쓴 씬")).toBe(false);

    const third = await detail(p.id, ch1.id);
    expect((getSuggestion(third.suggestionId!)!.payload as unknown as DetailPayload).replaces).toBe(2);
  });

  it("AC5: 장 삭제 시 그 장 씬만 지워지고, 장 재정렬 후에도 씬은 장을 따라간다", async () => {
    const { p, ch1, ch2 } = setup();
    addScene(p.id, ch1.id, { title: "1-1" });
    addScene(p.id, ch2.id, { title: "2-1" });
    addScene(p.id, ch2.id, { title: "2-2" });
    reorderChapters(p.id, [
      { id: ch2.id, actIndex: 0, orderIndex: 0 },
      { id: ch1.id, actIndex: 1, orderIndex: 0 },
    ]);
    const b = getProjectBundle(p.id)!;
    expect(b.scenes.map((s) => s.title)).toEqual(["2-1", "2-2", "1-1"]);
    deleteChapter(ch1.id);
    expect(listChapterScenes(ch1.id)).toHaveLength(0);
    expect(listChapterScenes(ch2.id)).toHaveLength(2);
  });

  it("AC5: 장이 지워진 뒤 채택하면 오류, 씬은 생기지 않는다", async () => {
    const { p, ch1 } = setup();
    const r = await detail(p.id, ch1.id);
    deleteChapter(ch1.id);
    expect(() => adoptSuggestion(r.suggestionId!)).toThrow(SuggestionTargetMissing);
    expect(getSuggestion(r.suggestionId!)!.status).toBe("pending");
    expect(getProjectBundle(p.id)!.scenes).toHaveLength(0);
  });

  it("AC6: 씬 CRUD·재정렬", () => {
    const { p, ch1, ch2 } = setup();
    const s1 = addScene(p.id, ch1.id, { title: "하나" });
    const s2 = addScene(p.id, ch1.id, {});
    const other = addScene(p.id, ch2.id, { title: "다른 장" });
    expect(s2.title).toBe("새 씬");
    expect(s2.orderIndex).toBe(1);
    const u = updateScene(s2.id, { title: "둘", psychology: "두려움", focus: ["psychology"], tension: 99 })!;
    expect([u.title, u.psychology, u.focus, u.tension]).toEqual(["둘", "두려움", ["psychology"], 10]);
    expect(reorderScenes(ch1.id, [s2.id, other.id])).toBeNull();
    expect(reorderScenes(ch1.id, [s2.id])).toBeNull();
    expect(reorderScenes(ch1.id, [s2.id, s1.id])!.map((s) => s.title)).toEqual(["둘", "하나"]);
    expect(deleteScene(s2.id)).toBe(true);
    expect(listChapterScenes(ch1.id).map((s) => [s.title, s.orderIndex])).toEqual([["하나", 0]]);
    expect(clearChapterScenes(ch1.id)).toBe(1);
    expect(listChapterScenes(ch2.id)).toHaveLength(1);
  });

  it("AC7: 집필 컨텍스트 — 씬이 있으면 씬 구성 블록, 없는 장의 card 해시는 그대로", () => {
    const { p, ch1, ch2 } = setup();
    const before = loadProjectWriteData(p.id);
    const h1 = buildWriteContext({ ...before, chapterId: ch1.id, prev: null }).hashParts.card;
    const legacy = buildWriteContext({ ...before, scenes: undefined, chapterId: ch2.id, prev: null }).hashParts.card;
    addScene(p.id, ch1.id, { title: "골목", summary: "추격", psychology: "공포" });
    const data = loadProjectWriteData(p.id);
    const ctx1 = buildWriteContext({ ...data, chapterId: ch1.id, prev: null });
    expect(ctx1.card).toContain("씬 구성");
    expect(ctx1.card).toContain("1. 골목 — 추격");
    expect(ctx1.card).toContain("심리: 공포");
    expect(ctx1.hashParts.card).not.toBe(h1);
    const ctx2 = buildWriteContext({ ...data, chapterId: ch2.id, prev: null });
    expect(ctx2.card).not.toContain("씬 구성");
    expect(ctx2.hashParts.card).toBe(legacy);
  });

  it("AC8: 실패하면 error 이벤트, 제안·씬 변화 없음, 로그에 본문 없음", async () => {
    const { p, ch1 } = setup();
    process.env.MOCK_FAIL_STEP = "detail";
    process.env.MOCK_FAIL_ALWAYS = "1";
    const r = await detail(p.id, ch1.id);
    expect(r.history.some((e) => e.type === "error")).toBe(true);
    expect(r.suggestionId).toBeNull();
    expect(listSuggestions(p.id)).toHaveLength(0);
    expect(listChapterScenes(ch1.id)).toHaveLength(0);
    const jobs = listRunJobs(r.runId);
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) expect(j.error ?? "").not.toContain(ch1.summary);
    expect(JSON.stringify(r.history)).not.toContain(ch1.summary);
  });
});

describe("원고에서 씬 나누기 (02 §9.7)", () => {
  it("원고가 없으면 400, 있으면 원고 본문이 프롬프트에 들어가고 제안이 만들어진다", async () => {
    const { p, ch1 } = setup();
    expect(() => startDetail(p.id, ch1.id, opts({ source: "manuscript" }))).toThrow(/원고가 없습니다/);
    createManuscript({ projectId: p.id, chapterId: ch1.id, body: "서하는 연못가에 섰다.\n\n안개 속에서 문양이 빛났다.", summary: "요약문", endState: "", origin: "user", kind: "write", contextHash: "" }, true);
    const spy = vi.spyOn(mockProvider, "generateStructured");
    const r = await detail(p.id, ch1.id, { source: "manuscript" });
    const prompt = spy.mock.calls[0][0].prompt;
    spy.mockRestore();
    expect(prompt).toContain("<원고>");
    expect(prompt).toContain("안개 속에서 문양이 빛났다");
    expect(prompt).not.toContain("현재 원고 요약");
    const sg = getSuggestion(r.suggestionId!)!;
    expect((sg.payload as unknown as DetailPayload).options.source).toBe("manuscript");
  });
  it("장 카드 기준이면 원고 본문은 넣지 않는다", async () => {
    const { p, ch1 } = setup();
    createManuscript({ projectId: p.id, chapterId: ch1.id, body: "비밀 본문 문장", summary: "요약문", endState: "", origin: "user", kind: "write", contextHash: "" }, true);
    const spy = vi.spyOn(mockProvider, "generateStructured");
    await detail(p.id, ch1.id);
    const prompt = spy.mock.calls[0][0].prompt;
    spy.mockRestore();
    expect(prompt).not.toContain("비밀 본문 문장");
    expect(prompt).toContain("현재 원고 요약: 요약문");
  });
  it("긴 원고는 상한 안에서 앞·끝을 남긴다", () => {
    const body = "가".repeat(MANUSCRIPT_MAX) + "끝문장";
    const c = clipManuscript(body);
    expect(c.length).toBeLessThan(MANUSCRIPT_MAX + 50);
    expect(c.endsWith("끝문장")).toBe(true);
    expect(c).toContain("생략");
  });
});
