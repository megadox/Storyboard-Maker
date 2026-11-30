/** 이어 만들기 (docs/02 §7.7 AC) — mock 제공자, 임시 DB */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { useTempDb, waitForRun } from "./helpers";
import { createProject, deleteProject, getProjectBundle, listProjectSummaries } from "@/server/repo/projects";
import { createChapter, createCharacter, createEvent, createRelationship, listRelationships } from "@/server/repo/entities";
import { getStyle, listProjectManuscripts, saveStyle } from "@/server/repo/manuscripts";
import { listRunJobs } from "@/server/repo/jobs";
import { startWrite } from "@/server/pipeline/write";
import { startDerive } from "@/server/pipeline/derive";
import { startAnalysis } from "@/server/pipeline/analyze";
import { buildDeriveContext, type DeriveManuscript } from "@/server/pipeline/derive-context";
import { derivePrompt } from "@/server/ai/prompts";
import { loadProjectWriteData } from "@/server/manuscripts";
import { HttpError } from "@/server/http";
import { mockFixture } from "@/server/ai/providers/mock";
import type { RunEvent } from "@/server/pipeline/events";

let env: ReturnType<typeof useTempDb>;
beforeAll(() => {
  env = useTempDb();
});
afterAll(() => env.cleanup());
afterEach(() => {
  for (const k of ["MOCK_FAIL_STEP", "MOCK_FAIL_MATCH", "MOCK_FAIL_ALWAYS", "MOCK_DELAY_MS"]) delete process.env[k];
});

const fixture = mockFixture("derive") as { synopsis: string; logline: string; characters: { key: string; goal: string }[] };

let seq = 0;
/**
 * 장 3개, 인물 4명(d 는 어느 장에도 없음).
 * 관계: a-b 동료(전 구간), a-c 숨김(3장에 드러남), b-c 적대(1장에서 끝남), a-d 동맹.
 */
function setup(names = ["강이현", "엘레나", "아르고스", "한서진"]) {
  seq++;
  const p = createProject({ title: `원작 ${seq}`, genre: "SF", targetLength: "단편", tone: "서정적", providerOverride: { provider: "mock" } });
  const [a, b, c, d] = names.map((name, i) => createCharacter(p.id, { name, role: i === 0 ? "protagonist" : "ally", goal: `${name}의 원래 목표`, color: "#123456" }));
  const chapters = [
    createChapter(p.id, { actIndex: 0, title: `출발 ${seq}`, summary: "이현이 떠난다", tension: 3, povCharacterId: a.id, characterIds: [a.id, b.id] }),
    createChapter(p.id, { actIndex: 1, title: `역류 ${seq}`, summary: "사고가 난다", tension: 7, povCharacterId: a.id, characterIds: [a.id, b.id, c.id] }),
    createChapter(p.id, { actIndex: 2, title: `목성으로 ${seq}`, summary: "목성으로 향한다", tension: 6, povCharacterId: a.id, characterIds: [a.id, c.id] }),
  ];
  createRelationship(p.id, { sourceId: a.id, targetId: b.id, type: "ally", label: "동료" });
  createRelationship(p.id, { sourceId: a.id, targetId: c.id, type: "secret", label: "비밀 설계자", hidden: true, validFrom: 3 });
  createRelationship(p.id, { sourceId: b.id, targetId: c.id, type: "enemy", label: "불신", validTo: 1 });
  createRelationship(p.id, { sourceId: a.id, targetId: d.id, type: "ally", label: "후원" });
  createEvent(p.id, { title: "사고", summary: "헬륨-3 역류", chapterId: chapters[1].id, characterIds: [a.id, c.id], location: "기관실", evidence: "" });
  saveStyle(p.id, { ...getStyle(p.id), targetCharsPerChapter: 1200, styleNotes: "짧은 문장" });
  return { p, chars: { a, b, c, d }, chapters };
}

async function derive(projectId: string, input: Parameters<typeof startDerive>[1]) {
  const runId = startDerive(projectId, input);
  const history = await waitForRun(runId, 20000);
  const done = history.find((e) => e.type === "done") as Extract<RunEvent, { type: "done" }> | undefined;
  return { runId, history, newId: done?.data.newProjectId ?? null };
}

const snapshot = (id: string) => {
  const b = getProjectBundle(id)!;
  return { characters: b.characters.length, relationships: b.relationships.length, chapters: b.chapters.length, manuscripts: listProjectManuscripts(id).length, title: b.project.title };
};

describe("이어 만들기 컨텍스트 (A20)", () => {
  it("AC3: sequel 은 마지막 장 원고의 summary·endState·끝부분, expand 는 대상 장 원고·앞뒤 장을 넣는다", () => {
    const { p, chapters } = setup();
    const data = loadProjectWriteData(p.id);
    const manuscripts = new Map<string, DeriveManuscript>([
      [chapters[0].id, { body: "1장 본문.", summary: "1장 원고 요약", endState: "1장 끝 상태" }],
      [chapters[1].id, { body: "2장 본문의 첫 문장.\n\n2장 본문의 끝 문장.", summary: "2장 원고 요약", endState: "2장 끝 상태" }],
      [chapters[2].id, { body: "앞부분.\n\n" + "목".repeat(4000) + ". 유로파의 얼음 아래로 내려간다.", summary: "3장 원고 요약", endState: "칼리스토 전진 기지" }],
    ]);
    const sequel = buildDeriveContext({ ...data, mode: "sequel", manuscripts });
    const sp = derivePrompt(sequel, { targetLength: "단편", title: "", instruction: "유로파 중심" }).prompt;
    expect(sequel.chapterNo).toBe(3);
    expect(sp).toContain("마지막 장 요약: 3장 원고 요약");
    expect(sp).toContain("끝 상태: 칼리스토 전진 기지");
    expect(sp).toContain("유로파의 얼음 아래로 내려간다.");
    expect(sp).not.toContain("앞부분."); // 끝 3,000자만
    expect(sp).toContain("유로파 중심");
    // 장 지도는 원고 summary 우선
    expect(sp).toContain("1장 출발");
    expect(sp).toContain("1장 원고 요약");
    expect(sp).not.toContain("이현이 떠난다");

    const expand = buildDeriveContext({ ...data, mode: "expand", chapterId: chapters[1].id, manuscripts });
    const ep = derivePrompt(expand, { targetLength: "중편", title: "역류의 밤", instruction: "" }).prompt;
    expect(expand.chapterNo).toBe(2);
    expect(ep).toContain("2장 본문의 첫 문장.");
    expect(ep).toContain(`1장 출발 ${seq} 요약: 1장 원고 요약`);
    expect(ep).toContain(`3장 목성으로 ${seq}: 목성으로 향한다`);
    expect(ep).toContain("헬륨-3 역류");
    expect(ep).toContain("작가가 정한 제목: 역류의 밤");
    // 2장 시점에 숨겨진 관계 표기
    expect(ep).toContain("2장 시점까지 아직 드러나지 않음");
    expect(sequel.manuscriptMissing).toBe(false);
  });

  it("원고가 없으면 카드 요약으로 대신하고 manuscriptMissing", () => {
    const { p, chapters } = setup();
    const ctx = buildDeriveContext({ ...loadProjectWriteData(p.id), mode: "sequel", manuscripts: new Map() });
    expect(ctx.manuscriptMissing).toBe(true);
    expect(ctx.focus).toContain(`카드 요약: ${chapters[2].summary}`);
  });
});

describe("이어 만들기 작업 (A21)", () => {
  it("AC1·AC6: sequel → 새 프로젝트, 원작 전체 인물·N장 유효 관계 이어받기, 원작은 그대로", async () => {
    const { p, chars } = setup();
    const w = startWrite(p.id, {});
    await waitForRun(w.runId, 20000);
    const before = snapshot(p.id);
    expect(before.manuscripts).toBe(3);

    const { runId, history, newId } = await derive(p.id, { mode: "sequel", instruction: "" });
    expect(history.find((e) => e.type === "error"), JSON.stringify(history)).toBeUndefined();
    expect(newId).toBeTruthy();
    const nb = getProjectBundle(newId!)!;
    expect(nb.story?.rawText).toBe(fixture.synopsis);
    expect(nb.project.title).toBe(`${p.title} 너머`);
    expect(nb.project.logline).toBe(fixture.logline);
    expect(nb.project.genre).toBe("SF");
    expect(nb.project.targetLength).toBe("단편");
    expect(nb.project.lineage).toMatchObject({ mode: "sequel", sourceProjectId: p.id, sourceTitle: p.title, chapterNo: 3 });
    expect(nb.sourceExists).toBe(true);
    expect(getStyle(newId!).styleNotes).toBe("짧은 문장");

    // 인물: 전체, user 출처, 색상 유지, c1(강이현) 목표만 갱신
    expect(nb.characters.map((c) => c.name)).toEqual(["강이현", "엘레나", "아르고스", "한서진"]);
    expect(nb.characters.every((c) => c.origin === "user" && c.color === "#123456")).toBe(true);
    expect(nb.characters[0].goal).toBe(fixture.characters.find((c) => c.key === "c1")!.goal);
    expect(nb.characters[1].goal).toBe(chars.b.goal);

    // 관계: 3장에 유효한 a-b, a-c(이미 드러남), a-d. 1장에서 끝난 b-c 는 빠짐
    const nameOf = new Map(nb.characters.map((c) => [c.id, c.name]));
    const rels = nb.relationships.map((r) => `${nameOf.get(r.sourceId)}-${nameOf.get(r.targetId)}:${r.hidden}:${r.validFrom}:${r.validTo}`).sort();
    expect(rels).toEqual(["강이현-아르고스:false:null:null", "강이현-엘레나:false:null:null", "강이현-한서진:false:null:null"]);

    // 원작은 그대로, 계보가 양쪽에 보인다
    expect(snapshot(p.id)).toEqual(before);
    expect(getProjectBundle(p.id)!.derivatives).toEqual([{ id: newId, title: nb.project.title, mode: "sequel", chapterNo: 3, stage: "draft" }]);
    expect(listProjectSummaries().find((s) => s.id === newId)!.lineage?.sourceProjectId).toBe(p.id);

    // AC6: 이벤트·작업 기록에 원고·시놉시스 본문이 없다
    const firstPara = fixture.synopsis.split("\n\n")[0];
    const ms = listProjectManuscripts(p.id)[0];
    const logged = JSON.stringify(history) + JSON.stringify(listRunJobs(runId).map((j) => j.error));
    expect(logged).not.toContain(firstPara);
    expect(logged).not.toContain(ms.body.slice(0, 40));
    expect(listRunJobs(runId)).toMatchObject([{ kind: "derive", step: "derive", status: "done", projectId: p.id }]);
  });

  it("AC2: expand(2장) → 그 장 인물만, 2장 시점에 숨겨진 관계는 hidden=true", async () => {
    const { p, chapters } = setup();
    const { newId, history } = await derive(p.id, { mode: "expand", chapterId: chapters[1].id, title: "역류의 밤", targetLength: "중편", instruction: "기관실 장면 중심" });
    expect(history.find((e) => e.type === "error")).toBeUndefined();
    const step = history.find((e) => e.type === "step" && e.data.status === "running") as Extract<RunEvent, { type: "step" }>;
    expect(step.data.detail).toContain("원고 없음");
    const nb = getProjectBundle(newId!)!;
    expect(nb.project.title).toBe("역류의 밤");
    expect(nb.project.targetLength).toBe("중편");
    expect(getStyle(newId!).targetCharsPerChapter).toBe(8000); // 분량이 바뀌면 새 기본값
    expect(nb.project.lineage).toMatchObject({ mode: "expand", chapterId: chapters[1].id, chapterNo: 2, chapterTitle: chapters[1].title });
    expect(nb.characters.map((c) => c.name)).toEqual(["강이현", "엘레나", "아르고스"]);
    const nameOf = new Map(nb.characters.map((c) => [c.id, c.name]));
    const rels = nb.relationships.map((r) => `${nameOf.get(r.sourceId)}-${nameOf.get(r.targetId)}:${r.hidden}`).sort();
    expect(rels).toEqual(["강이현-아르고스:true", "강이현-엘레나:false"]);
  });

  it("AC4: 파생 프로젝트를 분석해도 인물이 중복되지 않고, 이어받은 관계 쌍에 AI 관계가 추가되지 않는다", async () => {
    // mock 추출 픽스처의 인물 이름과 같게 만든다 (이연-강무혁 동맹이 relate 픽스처에도 있음)
    const { p } = setup(["이연", "강무혁", "한도윤", "소월"]);
    const { newId } = await derive(p.id, { mode: "sequel" });
    const r = startAnalysis(newId!);
    const h = await waitForRun(r, 20000);
    expect(h.find((e) => e.type === "error"), JSON.stringify(h.filter((e) => e.type === "error"))).toBeUndefined();
    const nb = getProjectBundle(newId!)!;
    const names = nb.characters.map((c) => c.name);
    expect(names.filter((n) => n === "이연")).toHaveLength(1);
    expect(names.filter((n) => n === "강무혁")).toHaveLength(1);
    const yi = nb.characters.find((c) => c.name === "이연")!;
    const kang = nb.characters.find((c) => c.name === "강무혁")!;
    const pair = listRelationships(newId!).filter((x) => [x.sourceId, x.targetId].sort().join() === [yi.id, kang.id].sort().join());
    expect(pair).toHaveLength(1);
    expect(pair[0].origin).toBe("user");
    expect(nb.structures.length).toBeGreaterThanOrEqual(2);
  });

  it("AC5: 잘못된 장 400, 장 없는 sequel 409, LLM 실패 시 새 프로젝트 없음", async () => {
    const { p } = setup();
    const other = setup();
    expect(() => startDerive(p.id, { mode: "expand", chapterId: other.chapters[0].id })).toThrow(HttpError);
    try {
      startDerive(p.id, { mode: "expand", chapterId: other.chapters[0].id });
    } catch (e) {
      expect((e as HttpError).status).toBe(400);
    }
    const empty = createProject({ title: "빈 프로젝트" });
    try {
      startDerive(empty.id, { mode: "sequel" });
      expect.unreachable();
    } catch (e) {
      expect((e as HttpError).status).toBe(409);
    }

    const count = listProjectSummaries().length;
    process.env.MOCK_FAIL_STEP = "derive";
    process.env.MOCK_FAIL_ALWAYS = "1";
    const { history, newId } = await derive(p.id, { mode: "sequel" });
    expect(newId).toBeNull();
    expect(history.find((e) => e.type === "error")).toMatchObject({ data: { code: "AI_OUTPUT_INVALID", step: "derive" } });
    expect(listProjectSummaries().length).toBe(count);
  });

  it("같은 프로젝트의 이어 만들기는 한 번에 하나, 원작 삭제 후에도 파생 프로젝트는 남는다", async () => {
    const { p } = setup();
    process.env.MOCK_DELAY_MS = "200";
    const runId = startDerive(p.id, { mode: "sequel" });
    expect(() => startDerive(p.id, { mode: "sequel" })).toThrow(/진행 중/);
    const h = await waitForRun(runId, 20000);
    const newId = (h.find((e) => e.type === "done") as Extract<RunEvent, { type: "done" }>).data.newProjectId!;
    deleteProject(p.id);
    const nb = getProjectBundle(newId)!;
    expect(nb.sourceExists).toBe(false);
    expect(nb.project.lineage?.sourceTitle).toBe(p.title);
    expect(nb.characters.length).toBe(4);
  });
});
