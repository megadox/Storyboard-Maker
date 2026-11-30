import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useTempDb, waitForRun } from "./helpers";
import { createProject, getProjectBundle } from "@/server/repo/projects";
import { saveStoryInput, startAnalysis, startMoreStructures } from "@/server/pipeline/analyze";
import { listRunJobs } from "@/server/repo/jobs";
import { adoptSuggestion, createCharacter, listChapters, listSuggestions, selectStructure } from "@/server/repo/entities";
import { startRegenerate } from "@/server/pipeline/regenerate";
import { checkConsistency } from "@/lib/consistency";
import { toMarkdown } from "@/lib/export";

const story = fs.readFileSync("fixtures/stories/02-synopsis.txt", "utf8");
let env: ReturnType<typeof useTempDb>;
beforeAll(() => {
  env = useTempDb();
});
afterAll(() => env.cleanup());

async function analyze(text = story) {
  const p = createProject({ title: "몰락한 왕가의 공주", genre: "판타지 사극", targetLength: "장편 (12장 이상)", tone: "비장함" });
  saveStoryInput(p.id, text);
  const runId = startAnalysis(p.id);
  const history = await waitForRun(runId);
  return { p, runId, history };
}

describe("분석 파이프라인 (docs/02 §3 AC)", () => {
  it("AC1: 6단계 모두 완료, 인물 ≥ 3, 후보 2~3개, 추천 1개", async () => {
    const { p, history } = await analyze();
    const err = history.find((e) => e.type === "error");
    expect(err, JSON.stringify(err)).toBeUndefined();
    const doneSteps = history.flatMap((e) => (e.type === "step" && (e.data.status === "done" || e.data.status === "cached") ? [e.data.step] : []));
    for (const s of ["preprocess", "extract", "relate", "structure", "validate", "render"]) expect(doneSteps).toContain(s);
    const b = getProjectBundle(p.id)!;
    expect(b.characters.length).toBeGreaterThanOrEqual(3);
    expect(b.characters.map((c) => c.name)).not.toContain("오라버니");
    expect(b.structures.length).toBeGreaterThanOrEqual(2);
    expect(b.structures.length).toBeLessThanOrEqual(3);
    expect(b.structures.filter((s) => s.recommended)).toHaveLength(1);
    expect(b.relationships).toHaveLength(7);
    expect(b.project.logline).not.toBe("");
  });

  it("AC2: 깨진 JSON → 재시도로 성공, attempts=2 기록", async () => {
    process.env.MOCK_FAIL_STEP = "extract";
    try {
      const { runId, history } = await analyze(story + "\n(재시도 테스트)");
      expect(history.find((e) => e.type === "error")).toBeUndefined();
      const ex = listRunJobs(runId).find((j) => j.step === "extract")!;
      expect(ex.attempts).toBe(2);
      expect(ex.status).toBe("done");
    } finally {
      delete process.env.MOCK_FAIL_STEP;
    }
  });

  it("AC3: 같은 입력 재분석 시 LLM 단계가 cached", async () => {
    await analyze(story + "\n(캐시 테스트)");
    const { runId } = await analyze(story + "\n(캐시 테스트)");
    const jobs = listRunJobs(runId);
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.every((j) => j.status === "cached")).toBe(true);
  });

  it("긴 원고는 청크 요약을 거친다", async () => {
    const long = fs.readFileSync("fixtures/stories/03-long-draft.txt", "utf8");
    const { runId, history } = await analyze(long);
    expect(history.find((e) => e.type === "error")).toBeUndefined();
    expect(listRunJobs(runId).filter((j) => j.step === "summarize").length).toBeGreaterThan(1);
  });

  it("재분석 시 사용자 인물은 보존된다", async () => {
    const { p } = await analyze();
    createCharacter(p.id, { name: "작가가 만든 인물" });
    saveStoryInput(p.id, story + "\n(재분석)");
    await waitForRun(startAnalysis(p.id));
    expect(getProjectBundle(p.id)!.characters.map((c) => c.name)).toContain("작가가 만든 인물");
  });
});

describe("구조 선택 → 재생성 → 채택 (F4, F12)", () => {
  it("선택한 후보의 장 수 = 작업공간 장 수", async () => {
    const { p } = await analyze();
    const st = getProjectBundle(p.id)!.structures[0];
    const chapters = selectStructure(p.id, st.id)!;
    expect(chapters).toHaveLength(st.chapters.length);
    expect(getProjectBundle(p.id)!.project.selectedStructureId).toBe(st.id);
  });

  it("채택 전에는 보드가 바뀌지 않고, 채택 후에만 바뀐다", async () => {
    const { p } = await analyze();
    const st = getProjectBundle(p.id)!.structures[0];
    selectStructure(p.id, st.id);
    const before = listChapters(p.id);
    const target = before[3];
    await waitForRun(startRegenerate(p.id, { targetType: "chapter", targetIds: [target.id], instruction: "복선 강화" }));
    const pending = listSuggestions(p.id, "pending");
    expect(pending.length).toBeGreaterThan(0);
    expect(listChapters(p.id)).toEqual(before);

    const add = pending.find((s) => s.kind === "chapter_add")!;
    adoptSuggestion(add.id);
    const after = listChapters(p.id);
    expect(after).toHaveLength(before.length + 1);
    const idx = after.findIndex((c) => c.id === target.id);
    expect(after[idx + 1].title).toBe("오라버니의 그림자");

    const upd = pending.find((s) => s.kind === "chapter_update")!;
    adoptSuggestion(upd.id);
    expect(listChapters(p.id).find((c) => c.id === target.id)!.title).toContain("들킬 뻔한 밤");
  });

  it("다른 구조 더 보기: 없는 템플릿 후보가 추가된다", async () => {
    const { p } = await analyze();
    const n = getProjectBundle(p.id)!.structures.length;
    const h = await waitForRun(startMoreStructures(p.id, null));
    expect(h.find((e) => e.type === "error")).toBeUndefined();
    const b = getProjectBundle(p.id)!;
    expect(b.structures).toHaveLength(n + 1);
    expect(b.structures.map((s) => s.templateType)).toContain("saveTheCat");
  });
});

describe("일관성 점검·내보내기 (F13, F14)", () => {
  it("소월 이탈과 복선 부족을 경고한다", async () => {
    const { p } = await analyze();
    const b0 = getProjectBundle(p.id)!;
    selectStructure(p.id, b0.structures.find((s) => s.templateType === "threeAct")!.id);
    const b = getProjectBundle(p.id)!;
    const issues = checkConsistency({
      characters: b.characters,
      relationships: b.relationships,
      chapters: b.chapters,
      structure: b.structures.find((s) => s.id === b.project.selectedStructureId) ?? null,
    });
    const codes = issues.map((i) => i.code);
    expect(codes).toContain("CHARACTER_DROPPED");
    expect(issues.find((i) => i.code === "CHARACTER_DROPPED")!.message).toContain("소월");
    expect(codes).toContain("HIDDEN_NO_FORESHADOW");
    expect(codes).not.toContain("CLIMAX_NOT_LAST_ACT");
  });

  it("Markdown 아웃라인에 인물·관계·장이 들어간다", async () => {
    const { p } = await analyze();
    selectStructure(p.id, getProjectBundle(p.id)!.structures[0].id);
    const md = toMarkdown(getProjectBundle(p.id)!);
    expect(md).toContain("# 몰락한 왕가의 공주");
    expect(md).toContain("| 이연 | 주인공");
    expect(md).toContain("비밀 동맹");
    expect(md).toContain("### 2막 대립");
    expect(md).toMatch(/12\. \*\*왕의 자리\*\*/);
  });
});
