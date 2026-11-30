/**
 * G-provider (docs/04 §2): 실제 제공자로 샘플 원고를 분석해 품질 기준을 확인한다.
 * 실제 과금/쿼터를 소모하므로 사람이 승인한 뒤에만 실행한다 (mock 제외 시 --yes 필요).
 *
 * 사용: npm run eval:provider -- --provider claude-cli --yes [--model <id>] [--only 01]
 * 기준: 모든 원고 스키마 통과(분석 완료), 인물 ≥ 3, 구조 후보 2~3개, 추천 1개
 *
 * 집필 평가(H7): npm run eval:provider -- --step write --provider claude-cli --yes [--model <id>] [--chars 3000]
 *   분석은 mock(무료)으로 하고 write 단계만 실제 제공자로 앞 2개 장을 쓴다.
 *   기준: 스키마 통과, 글자 수가 목표의 50~150%, 2장 집필 때 1장 원고가 앞 장으로 들어감.
 *   본문은 콘솔에 찍지 않고 임시 폴더의 파일로만 남긴다(사람 검토용).
 *
 * 이어 만들기 평가(M10): npm run eval:provider -- --step derive --source-db data/storyboard.db --provider claude-cli --yes
 *     [--mode sequel|expand] [--chapter <장 번호>] [--length 중편] [--instruction "..."]
 *   원본 DB 는 임시 폴더로 복사해서 쓴다(원본은 읽기만). 첫 프로젝트(또는 --project <제목 일부>)에서 derive 1회.
 *   기준: 완료, 시놉시스 2,000~6,000자(스키마 하한 800), 이어받은 인물 이름이 시놉시스에 1명 이상 등장.
 *
 * 장 세분화 평가(M12): npm run eval:provider -- --step detail --source-db data/storyboard.db --provider claude-cli --yes
 *     [--project <제목 일부>] [--chapter <장 번호, 기본 1>] [--count 4] [--change minimal|some]
 *   원본 DB 는 임시 폴더로 복사해서 쓴다. 기준: 완료, 씬 2~8개(지정 시 그 수), 씬마다 제목·요약·선택한 보강 요소가 비지 않음,
 *   등장 인물 ID 가 장 인물 안, 장 비트·목적·긴장도가 허용 범위 안.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProviderId } from "../src/lib/types";
import { PROVIDER_IDS } from "../src/lib/types";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const provider = arg("provider") as ProviderId | undefined;
const model = arg("model");
const only = arg("only");
const stepArg = arg("step");
const targetChars = Number(arg("chars") ?? 3000);

if (!provider || !PROVIDER_IDS.includes(provider)) {
  console.error(`--provider 가 필요합니다: ${PROVIDER_IDS.join(", ")}`);
  process.exit(2);
}
if (provider !== "mock" && !process.argv.includes("--yes")) {
  console.error("실제 제공자 평가는 과금/쿼터를 소모합니다. 사람 승인 후 --yes 를 붙여 실행하세요.");
  process.exit(2);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storyboard-eval-"));
process.env.STORYBOARD_DB_PATH = path.join(dir, "eval.db");
const sourceDb = arg("source-db");
if (stepArg === "derive" || stepArg === "detail") {
  if (!sourceDb || !fs.existsSync(sourceDb)) {
    console.error("--source-db <원작이 든 DB 경로> 가 필요합니다");
    process.exit(2);
  }
  // 원본은 읽기만: .db·-wal·-shm 을 함께 복사
  for (const ext of ["", "-wal", "-shm"]) if (fs.existsSync(sourceDb + ext)) fs.copyFileSync(sourceDb + ext, path.join(dir, "eval.db" + ext));
}
if (provider === "mock") process.env.STORYBOARD_FORCE_PROVIDER = "mock";
else delete process.env.STORYBOARD_FORCE_PROVIDER;

async function evalWrite() {
  const { createProject } = await import("../src/server/repo/projects");
  const { saveStoryInput, startAnalysis } = await import("../src/server/pipeline/analyze");
  const { getRun } = await import("../src/server/pipeline/events");
  const { listRunJobs } = await import("../src/server/repo/jobs");
  const { getSettings, saveSettings } = await import("../src/server/repo/settings");
  const { listStructures, selectStructure, listChapters } = await import("../src/server/repo/entities");
  const { getStyle, saveStyle, getCurrentManuscript } = await import("../src/server/repo/manuscripts");
  const { startWrite } = await import("../src/server/pipeline/write");
  const { closeDb } = await import("../src/server/db");
  const wait = async (runId: string) => {
    for (;;) {
      const r = getRun(runId);
      if (r?.finished) return r.history;
      await new Promise((res) => setTimeout(res, 200));
    }
  };

  // 분석 단계는 mock, write 단계만 평가 대상 제공자
  saveSettings({ ...getSettings(), defaultProvider: "mock", stepProviders: { write: { provider, model } } });
  const text = fs.readFileSync("fixtures/stories/02-synopsis.txt", "utf8");
  const p = createProject({ title: "집필 평가", genre: "판타지 사극", targetLength: "단편", tone: "비장함" });
  saveStoryInput(p.id, text);
  const ah = await wait(startAnalysis(p.id));
  if (ah.at(-1)?.type !== "done") throw new Error("mock 분석 실패");
  selectStructure(p.id, listStructures(p.id).find((s) => s.recommended)!.id);
  saveStyle(p.id, { ...getStyle(p.id), targetCharsPerChapter: targetChars });
  const chapters = listChapters(p.id).slice(0, 2);
  console.log(`eval(write): provider=${provider}${model ? ` model=${model}` : ""} · 장 ${chapters.length}개 · 목표 ${targetChars.toLocaleString()}자
`);

  const t0 = Date.now();
  const { runId } = startWrite(p.id, { chapterIds: chapters.map((c) => c.id) });
  const history = await wait(runId);
  const jobs = listRunJobs(runId).filter((j) => j.step === "write");
  const checks: [string, boolean][] = [];
  const last = history.at(-1);
  checks.push([`집필 완료${last?.type === "error" ? `: ${last.data.message}` : ""}`, last?.type === "done"]);
  const out: string[] = [];
  chapters.forEach((c, i) => {
    const m = getCurrentManuscript(c.id);
    const ratio = m ? m.charCount / targetChars : 0;
    checks.push([`${i + 1}장 글자 수 ${m?.charCount.toLocaleString() ?? 0}자 (${Math.round(ratio * 100)}%) ∈ [50%, 150%]`, !!m && ratio >= 0.5 && ratio <= 1.5]);
    if (m) out.push(`# ${i + 1}장 ${c.title}

${m.body}

> summary: ${m.summary}
> endState: ${m.endState}
> deviations: ${m.deviations.join(" / ") || "-"}
`);
  });
  const prevMissing = history.some((e) => e.type === "step" && e.data.chapterNo === 2 && e.data.detail?.includes("앞 장 원고 없음"));
  checks.push(["2장 집필 시 1장 원고를 앞 장으로 사용", !prevMissing && !!getCurrentManuscript(chapters[0].id)]);
  const file = path.join(dir, "eval-write.md");
  fs.writeFileSync(file, out.join("\n"), "utf8");
  const pass = checks.every(([, v]) => v);
  const tokens = jobs.reduce((a, j) => a + j.inputTokens + j.outputTokens, 0);
  console.log(`${pass ? "PASS" : "FAIL"} · ${((Date.now() - t0) / 1000).toFixed(1)}s · 호출 ${jobs.length} · 재시도 ${jobs.reduce((a, j) => a + Math.max(0, j.attempts - 1), 0)} · 토큰 ${tokens}`);
  for (const [label, v] of checks) console.log(`     ${v ? "✓" : "✗"} ${label}`);
  console.log(`
본문(사람 검토용): ${file}`);
  closeDb();
  process.exit(pass ? 0 : 1);
}

async function main() {
  const { createProject, getProjectBundle } = await import("../src/server/repo/projects");
  const { saveStoryInput, startAnalysis } = await import("../src/server/pipeline/analyze");
  const { getRun } = await import("../src/server/pipeline/events");
  const { listRunJobs } = await import("../src/server/repo/jobs");
  const { closeDb } = await import("../src/server/db");

  const files = fs
    .readdirSync("fixtures/stories")
    .filter((f) => f.endsWith(".txt") && (!only || f.startsWith(only)))
    .sort();
  let failures = 0;
  console.log(`eval: provider=${provider}${model ? ` model=${model}` : ""} · 원고 ${files.length}개\n`);

  for (const f of files) {
    const text = fs.readFileSync(path.join("fixtures/stories", f), "utf8");
    const p = createProject({ title: f, genre: "판타지 사극", targetLength: "장편 (12장 이상)", tone: "비장함", providerOverride: { provider, model } });
    saveStoryInput(p.id, text);
    const t0 = Date.now();
    const runId = startAnalysis(p.id);
    for (;;) {
      const r = getRun(runId);
      if (r?.finished) break;
      await new Promise((res) => setTimeout(res, 200));
    }
    const run = getRun(runId)!;
    const last = run.history.at(-1);
    const jobs = listRunJobs(runId);
    const tokens = jobs.reduce((a, j) => a + j.inputTokens + j.outputTokens, 0);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const checks: [string, boolean][] = [];
    if (last?.type === "done") {
      const b = getProjectBundle(p.id)!;
      checks.push([`인물 ${b.characters.length} ≥ 3`, b.characters.length >= 3]);
      checks.push([`구조 후보 ${b.structures.length} ∈ [2,3]`, b.structures.length >= 2 && b.structures.length <= 3]);
      checks.push([`추천 ${b.structures.filter((s) => s.recommended).length} = 1`, b.structures.filter((s) => s.recommended).length === 1]);
      checks.push([`관계 ${b.relationships.length}`, true]);
    } else {
      checks.push([`분석 실패: ${last?.type === "error" ? last.data.message : "알 수 없음"}`, false]);
    }
    const pass = checks.every(([, v]) => v);
    if (!pass) failures++;
    console.log(`${pass ? "PASS" : "FAIL"} ${f} · ${secs}s · 호출 ${jobs.length} · 재시도 ${jobs.reduce((a, j) => a + Math.max(0, j.attempts - 1), 0)} · 토큰 ${tokens}`);
    for (const [label, v] of checks) console.log(`     ${v ? "✓" : "✗"} ${label}`);
  }
  closeDb();
  console.log(`\n${failures ? `실패 ${failures}건` : "전부 통과"}`);
  process.exit(failures ? 1 : 0);
}

async function evalDerive() {
  const { listProjectSummaries, getProjectBundle } = await import("../src/server/repo/projects");
  const { listChapters } = await import("../src/server/repo/entities");
  const { getRun } = await import("../src/server/pipeline/events");
  const { listRunJobs } = await import("../src/server/repo/jobs");
  const { getSettings, saveSettings } = await import("../src/server/repo/settings");
  const { startDerive } = await import("../src/server/pipeline/derive");
  const { closeDb } = await import("../src/server/db");
  const mode = (arg("mode") ?? "sequel") as "sequel" | "expand";
  const want = arg("project");
  const src = listProjectSummaries().filter((p) => !p.lineage).find((p) => !want || p.title.includes(want));
  if (!src) throw new Error("원작 프로젝트를 찾지 못했습니다");
  const chapters = listChapters(src.id);
  const chapterNo = Number(arg("chapter") ?? 0);
  const chapterId = mode === "expand" ? chapters[chapterNo - 1]?.id : null;
  if (mode === "expand" && !chapterId) throw new Error("--chapter <장 번호> 가 필요합니다");
  saveSettings({ ...getSettings(), stepProviders: { ...getSettings().stepProviders, derive: { provider, model } } });
  console.log(`eval(derive): provider=${provider}${model ? ` model=${model}` : ""} · 「${src.title}」 · ${mode === "sequel" ? `마지막 ${chapters.length}장 이후 후속편` : `${chapterNo}장 확장`}
`);

  const t0 = Date.now();
  const runId = startDerive(src.id, { mode, chapterId, targetLength: arg("length"), instruction: arg("instruction") ?? "" });
  let history;
  for (;;) {
    const r = getRun(runId);
    if (r?.finished) {
      history = r.history;
      break;
    }
    await new Promise((res) => setTimeout(res, 200));
  }
  const jobs = listRunJobs(runId);
  const last = history.at(-1);
  const checks: [string, boolean][] = [[`완료${last?.type === "error" ? `: ${last.data.message}` : ""}`, last?.type === "done"]];
  let file = "";
  if (last?.type === "done" && last.data.newProjectId) {
    const nb = getProjectBundle(last.data.newProjectId)!;
    const syn = nb.story?.rawText ?? "";
    const len = Array.from(syn).length;
    checks.push([`시놉시스 ${len.toLocaleString()}자 ∈ [2,000, 6,000]`, len >= 2000 && len <= 6000]);
    const named = nb.characters.filter((c) => syn.includes(c.name.split(/\s+/)[0]));
    checks.push([`이어받은 인물 ${nb.characters.length}명 중 시놉시스 등장 ${named.length}명`, named.length >= 1]);
    const changed = nb.characters.filter((c) => getProjectBundle(src.id)!.characters.find((o) => o.name === c.name)?.goal !== c.goal);
    checks.push([`새 작품 기준으로 고친 인물 ${changed.length}명`, true]);
    checks.push([`관계 ${nb.relationships.length}개 이어받음`, true]);
    file = path.join(dir, "eval-derive.md");
    fs.writeFileSync(
      file,
      [`# ${nb.project.title}`, "", `> 로그라인: ${nb.project.logline}`, "", syn, "", "## 이어받은 인물", ...nb.characters.map((c) => `- ${c.name}: 목표 ${c.goal} / 결핍 ${c.flaw} / 아크 ${c.arc}`)].join("\n"),
      "utf8",
    );
  }
  const pass = checks.every(([, v]) => v);
  const tokens = jobs.reduce((a, j) => a + j.inputTokens + j.outputTokens, 0);
  console.log(`${pass ? "PASS" : "FAIL"} · ${((Date.now() - t0) / 1000).toFixed(1)}s · 호출 ${jobs.length} · 재시도 ${jobs.reduce((a, j) => a + Math.max(0, j.attempts - 1), 0)} · 토큰 ${tokens}`);
  for (const [label, v] of checks) console.log(`     ${v ? "✓" : "✗"} ${label}`);
  if (file) console.log(`
초안(사람 검토용): ${file}`);
  closeDb();
  process.exit(pass ? 0 : 1);
}

async function evalDetail() {
  const { listProjectSummaries, getProjectBundle } = await import("../src/server/repo/projects");
  const { listChapters } = await import("../src/server/repo/entities");
  const { getRun } = await import("../src/server/pipeline/events");
  const { listRunJobs } = await import("../src/server/repo/jobs");
  const { getSettings, saveSettings } = await import("../src/server/repo/settings");
  const { startDetail } = await import("../src/server/pipeline/detail");
  const { closeDb } = await import("../src/server/db");
  const want = arg("project");
  const src = listProjectSummaries().find((p) => !want || p.title.includes(want));
  if (!src) throw new Error("프로젝트를 찾지 못했습니다");
  const chapterNo = Number(arg("chapter") ?? 1);
  const ch = listChapters(src.id)[chapterNo - 1];
  if (!ch) throw new Error(`${chapterNo}장이 없습니다`);
  const sceneCount = arg("count") ? Number(arg("count")) : null;
  const change = (arg("change") ?? "minimal") as "minimal" | "some";
  const focus = ["psychology", "setting", "narrative"] as const;
  saveSettings({ ...getSettings(), stepProviders: { ...getSettings().stepProviders, detail: { provider, model } } });
  console.log(`eval(detail): provider=${provider}${model ? ` model=${model}` : ""} · 「${src.title}」 ${chapterNo}장 · 씬 ${sceneCount ?? "AI"} · ${change}
`);
  const t0 = Date.now();
  const runId = startDetail(src.id, ch.id, { focus: [...focus], sceneCount, change, instruction: "" });
  let history;
  for (;;) {
    const r = getRun(runId);
    if (r?.finished) {
      history = r.history;
      break;
    }
    await new Promise((res) => setTimeout(res, 200));
  }
  const jobs = listRunJobs(runId);
  const last = history.at(-1);
  const checks: [string, boolean][] = [[`완료${last?.type === "error" ? `: ${last.data.message}` : ""}`, last?.type === "done"]];
  let file = "";
  const sg = last?.type === "done" ? getProjectBundle(src.id)!.suggestions.find((s) => s.id === last.data.suggestionId) : undefined;
  if (sg) {
    const pl = sg.payload as unknown as import("../src/lib/types").DetailPayload;
    const n = pl.scenes.length;
    checks.push([`씬 ${n}개 ∈ ${sceneCount ? `{${sceneCount}}` : "[2, 8]"}`, sceneCount ? n === sceneCount : n >= 2 && n <= 8]);
    const empty = pl.scenes.filter((s) => !s.title.trim() || !s.summary.trim() || focus.some((f) => !String(s[f] ?? "").trim()));
    checks.push([`빈 필드가 있는 씬 ${empty.length}개`, empty.length === 0]);
    const allowed = new Set(ch.characterIds);
    const bad = pl.scenes.flatMap((s) => [...s.characterIds, ...(s.povCharacterId ? [s.povCharacterId] : [])]).filter((id) => !allowed.has(id));
    checks.push([`장 밖 인물 ID ${bad.length}개`, bad.length === 0]);
    const lim = change === "minimal" ? 1 : 2;
    checks.push([`장 긴장도 ${pl.before.tension} → ${pl.chapter.tension} (±${lim})`, Math.abs(pl.chapter.tension - pl.before.tension) <= lim]);
    if (change === "minimal") checks.push(["비트·목적 유지", pl.chapter.beat === pl.before.beat && pl.chapter.purpose === pl.before.purpose]);
    file = path.join(dir, "eval-detail.md");
    fs.writeFileSync(
      file,
      [`# ${chapterNo}장 ${ch.title}`, "", `> ${sg.rationale}`, "", ...pl.scenes.flatMap((s, i) => [`## 씬 ${i + 1}. ${s.title} (긴장도 ${s.tension})`, s.summary, "", `- 심리: ${s.psychology}`, `- 주변: ${s.setting}`, `- 서사: ${s.narrative}`, ""])].join("\n"),
      "utf8",
    );
  } else if (last?.type === "done") checks.push(["제안 생성", false]);
  const pass = checks.every(([, v]) => v);
  const tokens = jobs.reduce((a, j) => a + j.inputTokens + j.outputTokens, 0);
  console.log(`${pass ? "PASS" : "FAIL"} · ${((Date.now() - t0) / 1000).toFixed(1)}s · 호출 ${jobs.length} · 재시도 ${jobs.reduce((a, j) => a + Math.max(0, j.attempts - 1), 0)} · 토큰 ${tokens}`);
  for (const [label, v] of checks) console.log(`     ${v ? "✓" : "✗"} ${label}`);
  if (file) console.log(`
씬 초안(사람 검토용): ${file}`);
  closeDb();
  process.exit(pass ? 0 : 1);
}

(stepArg === "write" ? evalWrite() : stepArg === "derive" ? evalDerive() : stepArg === "detail" ? evalDetail() : main()).catch((e) => {
  console.error(e);
  process.exit(1);
});
