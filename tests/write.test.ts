import type { Scene } from "@/lib/types";
/** 본문 집필 (docs/02 §6.7 AC) — mock 제공자, 임시 DB */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { useTempDb, waitForRun } from "./helpers";
import { createProject, getProjectBundle } from "@/server/repo/projects";
import { createChapter, createCharacter, createEvent, createRelationship, listChapters, updateChapter } from "@/server/repo/entities";
import { countManuscripts, getCurrentManuscript, getStyle, listChapterVersions, listProjectManuscripts, saveStyle } from "@/server/repo/manuscripts";
import { addScene } from "@/server/repo/scenes";
import { countSceneBreaks } from "@/lib/scene-break";
import { listRunJobs } from "@/server/repo/jobs";
import { manuscriptOverview, saveEdit, makeCurrent, deviationsToSuggestion, EDIT_MERGE_MS } from "@/server/manuscripts";
import { partTargets, resummarize, startRewrite, startWrite } from "@/server/pipeline/write";
import { buildWriteContext, isSecretAt, staleReasons, tailAtSentence } from "@/server/pipeline/write-context";
import { writePrompt } from "@/server/ai/prompts";
import { cancelRun } from "@/server/pipeline/events";
import { HttpError } from "@/server/http";
import { toManuscript } from "@/lib/export";
import type { RunEvent } from "@/server/pipeline/events";

let env: ReturnType<typeof useTempDb>;
beforeAll(() => {
  env = useTempDb();
});
afterAll(() => env.cleanup());
afterEach(() => {
  for (const k of ["MOCK_FAIL_STEP", "MOCK_FAIL_MATCH", "MOCK_FAIL_ALWAYS", "MOCK_DELAY_MS", "MOCK_BREAKS"]) delete process.env[k];
});

let seq = 0;
/** 장 3개·인물 3명·숨겨진 관계(3장에 드러남)를 가진 프로젝트 */
function setup(targetChars = 3000) {
  seq++;
  const p = createProject({ title: `집필 테스트 ${seq}`, genre: "SF", targetLength: "단편", tone: "서정적" });
  const a = createCharacter(p.id, { name: "강이현", role: "protagonist", goal: "화성 정착", flaw: "고립" });
  const b = createCharacter(p.id, { name: "엘레나", role: "ally" });
  const c = createCharacter(p.id, { name: "아르고스", role: "ally" });
  const chapters = [
    createChapter(p.id, { actIndex: 0, title: `출발 ${seq}`, summary: "이현이 떠난다", tension: 3, povCharacterId: a.id, characterIds: [a.id, b.id] }),
    createChapter(p.id, { actIndex: 1, title: `역류 ${seq}`, summary: "사고가 난다", tension: 7, povCharacterId: a.id, characterIds: [a.id, b.id, c.id] }),
    createChapter(p.id, { actIndex: 1, title: `진실 ${seq}`, summary: "비밀이 드러난다", tension: 9, povCharacterId: a.id, characterIds: [a.id, c.id] }),
  ];
  createRelationship(p.id, { sourceId: a.id, targetId: b.id, type: "ally", label: "동료" });
  createRelationship(p.id, { sourceId: a.id, targetId: c.id, type: "secret", label: "비밀 설계자", hidden: true, validFrom: 3 });
  createEvent(p.id, { title: "발사", summary: "헤스타 1호 발사", chapterId: chapters[0].id, characterIds: [a.id], location: "발사대", evidence: "" });
  saveStyle(p.id, { ...getStyle(p.id), targetCharsPerChapter: targetChars });
  return { p, chars: { a, b, c }, chapters };
}

async function write(projectId: string, req: Parameters<typeof startWrite>[1] = {}) {
  const { runId, plan } = startWrite(projectId, req);
  const history = await waitForRun(runId, 20000);
  return { runId, plan, history };
}

const stepEvents = (h: RunEvent[]) => h.flatMap((e) => (e.type === "step" ? [e.data] : []));

describe("집필 컨텍스트 (A16)", () => {
  it("AC2: 2장 컨텍스트·프롬프트에 1장 원고의 summary·endState·끝부분이 들어간다", () => {
    const { p, chapters } = setup();
    const data = getProjectBundle(p.id)!;
    const prevBody = "첫 문단이다.\n\n" + "가".repeat(2000) + ". 마지막 문장은 여기서 끝난다.";
    const ctx = buildWriteContext({
      project: data.project,
      style: getStyle(p.id),
      acts: [],
      chapters: listChapters(p.id),
      characters: data.characters,
      relationships: data.relationships,
      events: data.events,
      chapterId: chapters[1].id,
      prev: { body: prevBody, summary: "앞 장 요약 XYZ", endState: "끝 상태 QRS" },
    });
    expect(ctx.chapterNo).toBe(2);
    const prompt = writePrompt(ctx, getStyle(p.id), { index: 0, total: 1, targetChars: 3000, previousParts: null }, "").prompt;
    expect(prompt).toContain("앞 장 요약 XYZ");
    expect(prompt).toContain("끝 상태 QRS");
    expect(prompt).toContain("마지막 문장은 여기서 끝난다.");
    expect(prompt).not.toContain("첫 문단이다");
    expect(prompt).toMatch(/^장 제목: 역류/m);
    expect(prompt).toContain("목표 분량: 약 3,000자");
  });

  it("씬이 여럿인 장은 씬 구분선(＊) 규칙을 프롬프트에 넣고, 씬이 없으면 넣지 않는다", () => {
    const { p, chapters } = setup();
    const data = getProjectBundle(p.id)!;
    const base = { project: data.project, style: getStyle(p.id), acts: [], chapters: listChapters(p.id), characters: data.characters, relationships: data.relationships, events: data.events, chapterId: chapters[0].id, prev: null };
    const scenes = [0, 1, 2].map((i) => ({ id: `s${i}`, chapterId: chapters[0].id, orderIndex: i, title: `씬${i}`, summary: "", psychology: "", setting: "", narrative: "" })) as unknown as Scene[];
    const withScenes = buildWriteContext({ ...base, scenes });
    expect(withScenes.sceneCount).toBe(3);
    const prompt = writePrompt(withScenes, getStyle(p.id), { index: 0, total: 1, targetChars: 3000, previousParts: null }, "").prompt;
    expect(prompt).toContain("`＊` 한 글자만 있는 문단");
    expect(prompt).toContain("장 전체에 2개");
    const none = writePrompt(buildWriteContext(base), getStyle(p.id), { index: 0, total: 1, targetChars: 3000, previousParts: null }, "").prompt;
    expect(none).not.toContain("씬 구분");
  });

  it("AC3: 숨겨진 관계는 드러나는 장 전에는 '명시 금지', 그 뒤에는 일반 관계", () => {
    const { p, chapters } = setup();
    const b = getProjectBundle(p.id)!;
    const base = { project: b.project, style: getStyle(p.id), acts: [], chapters: listChapters(p.id), characters: b.characters, relationships: b.relationships, events: b.events, prev: null };
    const at2 = buildWriteContext({ ...base, chapterId: chapters[1].id }).relations.find((r) => r.b === "아르고스")!;
    const at3 = buildWriteContext({ ...base, chapterId: chapters[2].id }).relations.find((r) => r.b === "아르고스")!;
    expect(at2.secret).toBe(true);
    expect(at2.text).toContain("명시 금지");
    expect(at3.secret).toBe(false);
    expect(at3.text).not.toContain("명시 금지");
    // 1장엔 아르고스가 등장하지 않으므로 관계 자체가 없다
    expect(buildWriteContext({ ...base, chapterId: chapters[0].id }).relations.some((r) => r.b === "아르고스")).toBe(false);
    expect(isSecretAt({ hidden: true, validFrom: null }, 5)).toBe(true);
  });

  it("끝부분 자르기는 문장 경계에서 시작한다", () => {
    const body = "앞부분 문장입니다. " + "나".repeat(50) + ". 뒤 문장.";
    expect(tailAtSentence(body, 30)).toBe("뒤 문장.");
    expect(tailAtSentence("짧은 본문.", 30)).toBe("짧은 본문.");
  });

  it("partTargets: 상한 6,000자를 넘으면 파트로 나눈다", () => {
    expect(partTargets(5000)).toEqual([5000]);
    expect(partTargets(8000)).toEqual([4000, 4000]);
    expect(partTargets(13000)).toEqual([4333, 4333, 4333]);
  });
});

describe("집필 작업 (A17·A18)", () => {
  it("AC1: 전체 집필 → 모든 장에 원고 1개, 현재 지정, 장 번호 순서", async () => {
    const { p, chapters } = setup();
    const { history, plan } = await write(p.id);
    expect(history.find((e) => e.type === "error"), JSON.stringify(history.at(-1))).toBeUndefined();
    expect(plan).toMatchObject({ chapters: 3, skipped: 0, calls: 3 });
    const done = stepEvents(history).filter((s) => s.step === "write" && (s.status === "done" || s.status === "cached"));
    expect(done.map((s) => s.chapterNo)).toEqual([1, 2, 3]);
    for (const ch of listChapters(p.id)) {
      expect(listChapterVersions(ch.id)).toHaveLength(1);
      const cur = getCurrentManuscript(ch.id)!;
      expect(cur.origin).toBe("ai");
      expect(cur.charCount).toBeGreaterThanOrEqual(1500);
      expect(cur.body).toContain(ch.title); // mock 이 장 제목을 본문에 넣음 → 장마다 다른 프롬프트
    }
    expect(chapters).toHaveLength(3);
    // 2장 집필 시 1장 원고가 앞 장으로 들어갔는지(앞 장 원고 없음 표시가 2·3장에 없어야 함)
    expect(stepEvents(history).filter((s) => s.detail?.includes("앞 장 원고 없음"))).toHaveLength(0);
  });

  it("AC4: 목표 8,000자 → 장마다 write 호출 2회, 버전 1개, 본문 = 두 파트 연결", async () => {
    const { p } = setup(8000);
    const { runId, history } = await write(p.id, { chapterIds: [listChapters(p.id)[0].id] });
    expect(history.find((e) => e.type === "error")).toBeUndefined();
    const jobs = listRunJobs(runId).filter((j) => j.step === "write");
    expect(jobs).toHaveLength(2);
    const ch = listChapters(p.id)[0];
    expect(listChapterVersions(ch.id)).toHaveLength(1);
    const m = getCurrentManuscript(ch.id)!;
    expect(m.charCount).toBeGreaterThanOrEqual(8000);
    expect(m.body.split("\n\n").length).toBeGreaterThan(4);
  });

  describe("씬 구분선 개수 검사", () => {
    async function run(mode: string | null, targetChars = 3000) {
      const { p, chapters } = setup(targetChars);
      for (const title of ["하나", "둘", "셋"]) addScene(p.id, chapters[0].id, { title });
      if (mode) process.env.MOCK_BREAKS = mode;
      const { runId, history } = await write(p.id, { chapterIds: [chapters[0].id] });
      expect(history.find((e) => e.type === "error")).toBeUndefined();
      const jobs = listRunJobs(runId).filter((j) => j.step === "write");
      return { jobs, body: getCurrentManuscript(chapters[0].id)!.body, last: stepEvents(history).at(-1)! };
    }
    it("맞으면 한 번에 끝난다", async () => {
      const { jobs, body, last } = await run(null);
      expect(jobs[0].attempts).toBe(1);
      expect(countSceneBreaks(body)).toBe(2);
      expect(last.detail ?? "").not.toContain("구분선");
    });
    it("빠뜨리면 자동으로 다시 생성한다", async () => {
      const { jobs, body } = await run("once");
      expect(jobs[0].attempts).toBe(2);
      expect(countSceneBreaks(body)).toBe(2);
    });
    it("끝까지 안 맞아도 원고는 저장하고 알린다", async () => {
      const { jobs, body, last } = await run("always");
      expect(jobs[0]).toMatchObject({ attempts: 3, status: "done" });
      expect(countSceneBreaks(body)).toBe(0);
      expect(last.detail).toContain("0개 / 필요 2개");
    });
    it("파트로 나눠 쓰면 마지막 파트에서 남은 개수를 채운다", async () => {
      const { jobs, body } = await run("once", 8000);
      expect(jobs.map((j) => j.attempts)).toEqual([1, 2]);
      expect(countSceneBreaks(body)).toBe(2);
    });
  });

  describe("구간 다시 쓰기의 씬 구분선 검사", () => {
    async function run(mode: string | null) {
      const { p, chapters } = setup();
      for (const title of ["하나", "둘", "셋"]) addScene(p.id, chapters[0].id, { title });
      await write(p.id, { chapterIds: [chapters[0].id] });
      const cur = getCurrentManuscript(chapters[0].id)!;
      expect(countSceneBreaks(cur.body)).toBe(2);
      if (mode) process.env.MOCK_BREAKS = mode;
      const { runId } = startRewrite(chapters[0].id, { instruction: "", range: { start: 0, end: cur.body.length }, baseVersionId: cur.id });
      const history = await waitForRun(runId);
      expect(history.find((e) => e.type === "error")).toBeUndefined();
      const newest = listChapterVersions(chapters[0].id)[0];
      const body = listProjectManuscripts(p.id).find((m) => m.id === newest.id)!.body;
      return { job: listRunJobs(runId).find((j) => j.step === "rewrite")!, breaks: countSceneBreaks(body), last: stepEvents(history).at(-1)! };
    }
    it("구분선을 지키면 한 번에 끝난다", async () => {
      const { job, breaks, last } = await run(null);
      expect([job.attempts, breaks, last.detail]).toEqual([1, 2, undefined]);
    });
    it("빠뜨리면 자동으로 다시 쓴다", async () => {
      const { job, breaks } = await run("once");
      expect([job.attempts, breaks]).toEqual([2, 2]);
    });
    it("끝까지 안 맞으면 새 버전은 남기고 알린다", async () => {
      const { job, breaks, last } = await run("always");
      expect([job.attempts, breaks]).toEqual([3, 0]);
      expect(last.detail).toContain("2개 → 0개");
    });
  });

  it("AC5: 깨진 JSON 재시도(attempts=2), 계속 실패하면 그 장에서 멈추고 재요청 시 이어진다", async () => {
    const { p, chapters } = setup();
    process.env.MOCK_FAIL_STEP = "write";
    const r1 = await write(p.id, { chapterIds: [chapters[0].id] });
    expect(r1.history.find((e) => e.type === "error")).toBeUndefined();
    expect(listRunJobs(r1.runId).find((j) => j.step === "write")!.attempts).toBe(2);

    process.env.MOCK_FAIL_ALWAYS = "1";
    process.env.MOCK_FAIL_MATCH = `장 제목: ${chapters[1].title}`;
    const r2 = await write(p.id);
    const err = r2.history.find((e) => e.type === "error");
    expect(err?.type === "error" && err.data.chapterId).toBe(chapters[1].id);
    expect(getCurrentManuscript(chapters[0].id)).not.toBeNull();
    expect(getCurrentManuscript(chapters[1].id)).toBeNull();
    expect(getCurrentManuscript(chapters[2].id)).toBeNull();

    for (const k of ["MOCK_FAIL_STEP", "MOCK_FAIL_MATCH", "MOCK_FAIL_ALWAYS"]) delete process.env[k];
    const r3 = await write(p.id);
    expect(r3.history.find((e) => e.type === "error")).toBeUndefined();
    const steps = stepEvents(r3.history);
    expect(steps.find((s) => s.chapterId === chapters[0].id)?.status).toBe("skipped");
    expect(getCurrentManuscript(chapters[1].id)).not.toBeNull();
    expect(getCurrentManuscript(chapters[2].id)).not.toBeNull();
  });

  it("AC6: 작가가 편집한 장에 다시 집필(overwrite) → 새 AI 버전, 현재 원고는 작가 버전 유지", async () => {
    const { p, chapters } = setup();
    await write(p.id, { chapterIds: [chapters[0].id] });
    const ai = getCurrentManuscript(chapters[0].id)!;
    const edited = saveEdit(chapters[0].id, ai.body + "\n\n작가가 덧붙인 문단.", ai.id);
    expect(edited.origin).toBe("user");
    const { history } = await write(p.id, { chapterIds: [chapters[0].id], overwrite: true, instruction: "더 서정적으로" });
    expect(history.find((e) => e.type === "error")).toBeUndefined();
    const versions = listChapterVersions(chapters[0].id);
    expect(versions).toHaveLength(3);
    expect(versions[0].origin).toBe("ai");
    expect(versions[0].instruction).toBe("더 서정적으로");
    expect(getCurrentManuscript(chapters[0].id)!.id).toBe(edited.id);
    const ov = manuscriptOverview(p.id).chapters[0];
    expect(ov.status).toBe("edited");
    expect(ov.newerVersionId).toBe(versions[0].id);
  });

  it("AC7: 카드·앞 장을 바꾸면 갱신 필요, 다시 쓰고 지정하면 해제", async () => {
    const { p, chapters } = setup();
    await write(p.id);
    expect(manuscriptOverview(p.id).chapters.every((c) => c.staleReasons.length === 0)).toBe(true);

    updateChapter(chapters[1].id, { summary: "사고 대신 반란이 일어난다" });
    let ov = manuscriptOverview(p.id);
    expect(ov.chapters[1].staleReasons).toEqual(["card"]);
    expect(ov.chapters[0].staleReasons).toEqual([]);

    // 1장 원고 끝부분을 고치면 2장 컨텍스트(앞 장)가 바뀐다
    const m1 = getCurrentManuscript(chapters[0].id)!;
    saveEdit(chapters[0].id, m1.body + "\n\n새로 쓴 마지막 장면.", m1.id);
    ov = manuscriptOverview(p.id);
    expect(ov.chapters[1].staleReasons.sort()).toEqual(["card", "prev"]);

    await write(p.id, { chapterIds: [chapters[1].id], overwrite: true });
    const newest = listChapterVersions(chapters[1].id)[0];
    makeCurrent(newest.id);
    ov = manuscriptOverview(p.id);
    expect(ov.chapters[1].staleReasons).toEqual([]);
    expect(staleReasons("", { card: "a", characters: "b", relations: "c", prev: "d", style: "e" })).toEqual([]);
  });

  it("동시 실행 제한: 집필 중 재요청은 CONFLICT", async () => {
    const { p } = setup();
    process.env.MOCK_DELAY_MS = "50";
    const { runId } = startWrite(p.id, {});
    expect(() => startWrite(p.id, {})).toThrow(HttpError);
    await waitForRun(runId, 20000);
  });

  it("AC9: 취소하면 다음 장이 시작되지 않고 CANCELLED 로 끝난다", async () => {
    const { p, chapters } = setup();
    process.env.MOCK_DELAY_MS = "150";
    const { runId } = startWrite(p.id, {});
    await new Promise((r) => setTimeout(r, 30));
    expect(cancelRun(runId)).toBe(true);
    const history = await waitForRun(runId, 20000);
    const err = history.find((e) => e.type === "error");
    expect(err?.type === "error" && err.data.code).toBe("CANCELLED");
    expect(getCurrentManuscript(chapters[2].id)).toBeNull();
  });

  it("AC11: 원고 본문은 이벤트·ai_jobs.error 에 남지 않는다", async () => {
    const { p } = setup();
    const { runId, history } = await write(p.id);
    const body = getCurrentManuscript(listChapters(p.id)[0].id)!.body;
    const sample = body.slice(30, 60);
    expect(JSON.stringify(history)).not.toContain(sample);
    for (const j of listRunJobs(runId)) expect(j.error ?? "").not.toContain(sample);
  });
});

describe("편집·다시 쓰기·내보내기", () => {
  it("편집 병합: 5분 안 연속 편집은 같은 버전, 이후는 새 버전", async () => {
    const { p, chapters } = setup();
    const ch = chapters[0].id;
    const v1 = saveEdit(ch, "작가가 직접 쓴 첫 문장.", null);
    expect(v1.contextHash).not.toBe(""); // 빈 장에 직접 쓰면 그 시점 컨텍스트를 기록
    const v1b = saveEdit(ch, "작가가 직접 쓴 첫 문장. 둘째 문장.", v1.id);
    expect(v1b.id).toBe(v1.id);
    const later = Date.parse(v1b.updatedAt) + EDIT_MERGE_MS + 1000;
    const v2 = saveEdit(ch, "작가가 직접 쓴 첫 문장. 둘째 문장. 셋째.", v1.id, later);
    expect(v2.id).not.toBe(v1.id);
    expect(v2.version).toBe(2);
    expect(countManuscripts(p.id)).toEqual({ versions: 2, chapters: 1 });
  });

  it("AC8: baseVersionId 가 현재와 다르면 CONFLICT, 본문은 그대로", () => {
    const { chapters } = setup();
    const ch = chapters[0].id;
    const v1 = saveEdit(ch, "처음 본문.", null);
    let err: unknown;
    try {
      saveEdit(ch, "덮어쓰기 시도", "old-version-id");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(409);
    expect(getCurrentManuscript(ch)!.body).toBe("처음 본문.");
    expect(getCurrentManuscript(ch)!.id).toBe(v1.id);
  });

  it("A19: 구간 다시 쓰기 → 새 버전(현재 유지), 구간만 바뀜", async () => {
    const { p, chapters } = setup();
    await write(p.id, { chapterIds: [chapters[0].id] });
    const cur = getCurrentManuscript(chapters[0].id)!;
    const start = 10;
    const end = 40;
    const { runId } = startRewrite(chapters[0].id, { instruction: "더 극적으로", range: { start, end }, baseVersionId: cur.id });
    const history = await waitForRun(runId);
    expect(history.find((e) => e.type === "error")).toBeUndefined();
    const newest = listChapterVersions(chapters[0].id)[0];
    expect(newest.kind).toBe("rewrite");
    expect(getCurrentManuscript(chapters[0].id)!.id).toBe(cur.id);
    const full = listProjectManuscripts(p.id).find((m) => m.id === newest.id)!;
    expect(full.body.startsWith(cur.body.slice(0, start) + "(다시 쓴 구간)")).toBe(true);
    expect(full.body.endsWith(cur.body.slice(end))).toBe(true);
    expect(() => startRewrite(chapters[0].id, { instruction: "", range: { start: 0, end: cur.body.length + 5 } })).toThrow(HttpError);
  });

  it("AC10: 원고 내보내기에 모든 장 제목과 현재 원고가 순서대로", async () => {
    const { p, chapters } = setup();
    await write(p.id, { chapterIds: [chapters[0].id, chapters[1].id] });
    const b = getProjectBundle(p.id)!;
    const bodies = new Map(listProjectManuscripts(p.id).map((m) => [m.id, m.body]));
    const md = toManuscript(b, bodies, "md");
    const pos = chapters.map((c, i) => md.indexOf(`### ${i + 1}장 ${c.title}`));
    expect(pos.every((x) => x >= 0)).toBe(true);
    expect(pos).toEqual([...pos].sort((x, y) => x - y));
    expect(md).toContain(getCurrentManuscript(chapters[1].id)!.body.slice(0, 40));
    expect(md.slice(pos[2])).toContain("(미작성)");
    const txt = toManuscript(b, bodies, "txt");
    expect(txt).toContain(`3장 ${chapters[2].title}`);
    expect(txt).not.toContain("###");
  });

  it("카드에 반영: 원고 요약으로 chapter_update 제안(pending) 생성, 채택 전 카드 불변", async () => {
    const { p, chapters } = setup();
    await write(p.id, { chapterIds: [chapters[0].id] });
    const m = getCurrentManuscript(chapters[0].id)!;
    const sg = deviationsToSuggestion(m.id);
    expect(sg.kind).toBe("chapter_update");
    expect(sg.status).toBe("pending");
    expect(sg.targetId).toBe(chapters[0].id);
    expect((sg.payload.chapter as { summary: string }).summary).toBe(m.summary);
    expect(listChapters(p.id)[0].summary).toBe("이현이 떠난다");
  });

  it("요약 다시 만들기: 작가 편집 버전의 summary 를 새로 만든다", async () => {
    const { p, chapters } = setup();
    await write(p.id, { chapterIds: [chapters[0].id] });
    const ai = getCurrentManuscript(chapters[0].id)!;
    const ed = saveEdit(chapters[0].id, ai.body + "\n\n덧붙임.", ai.id);
    expect(ed.summary).toBe(ai.summary); // 편집 버전은 AI 요약을 물려받는다
    const r = await resummarize(ed.id);
    expect(r!.summary).not.toBe(ai.summary);
    expect(r!.summary.length).toBeGreaterThan(0);
    expect(getCurrentManuscript(chapters[0].id)!.body).toBe(ed.body);
  });

  it("장 삭제 시 원고도 삭제(cascade)", async () => {
    const { p, chapters } = setup();
    await write(p.id, { chapterIds: [chapters[0].id] });
    const { deleteChapter } = await import("@/server/repo/entities");
    deleteChapter(chapters[0].id);
    expect(countManuscripts(p.id).versions).toBe(0);
  });
});
