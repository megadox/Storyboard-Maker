/**
 * G-smoke (docs/04 §2): 서버를 mock 제공자·임시 DB로 띄우고 핵심 HTTP 흐름을 완주한다.
 * 생성 → 분석(SSE) → 구조 선택 → 편집(인물·관계·장·재정렬·재제안 채택) → 일관성 → 내보내기
 * → 본문 집필(SSE)·원고 편집·구간 다시 쓰기·원고 내보내기·원고 보호(M9) → 이어 만들기(M10)
 *
 * 사용: npm run smoke            (next dev 로 기동)
 *       npm run smoke -- --start (빌드 산출물로 next start 기동; npm run build 선행)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PORT = Number(process.env.SMOKE_PORT ?? 3107);
const BASE = `http://127.0.0.1:${PORT}`;
const useStart = process.argv.includes("--start");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storyboard-smoke-"));

const env = {
  ...process.env,
  STORYBOARD_DB_PATH: path.join(dir, "smoke.db"),
  STORYBOARD_ENV_FILE: path.join(dir, ".env.local"),
  STORYBOARD_FORCE_PROVIDER: "mock",
  PORT: String(PORT),
  NEXT_TELEMETRY_DISABLED: "1",
};

const nextBin = path.join("node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [nextBin, useStart ? "start" : "dev", "-p", String(PORT), "-H", "127.0.0.1"], { env, stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

let step = 0;
function ok(msg: string) {
  step++;
  console.log(`  ✓ ${String(step).padStart(2)} ${msg}`);
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`검증 실패: ${msg}`);
}

async function call<T = Record<string, unknown>>(method: string, url: string, json?: unknown, expect = [200, 201, 202]): Promise<T> {
  const r = await fetch(BASE + url, { method, headers: json !== undefined ? { "content-type": "application/json" } : undefined, body: json !== undefined ? JSON.stringify(json) : undefined });
  const text = await r.text();
  if (!expect.includes(r.status)) throw new Error(`${method} ${url} → ${r.status} ${text.slice(0, 300)}`);
  return (text && r.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text) as T;
}

/** SSE 를 끝까지 읽어 이벤트 목록 반환 */
async function readRun(runId: string, timeoutMs = 60_000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  const r = await fetch(`${BASE}/api/jobs/${runId}/events`, { signal: ac.signal });
  const text = await r.text();
  clearTimeout(t);
  return text
    .split("\n\n")
    .map((blk) => ({ event: /^event: (.+)$/m.exec(blk)?.[1], data: /^data: (.+)$/m.exec(blk)?.[1] }))
    .filter((e) => e.event)
    .map((e) => ({ type: e.event!, data: JSON.parse(e.data ?? "{}") }));
}

async function waitReady() {
  const start = Date.now();
  for (;;) {
    try {
      const r = await fetch(`${BASE}/api/projects`);
      if (r.ok) return;
    } catch {
      /* 아직 기동 전 */
    }
    if (server.exitCode !== null) throw new Error("서버가 종료되었습니다 (같은 폴더에서 next dev 가 이미 실행 중이면 끄거나, 빌드 후 --start 로 실행)");
    if (Date.now() - start > 120_000) throw new Error("서버 기동 시간 초과");
    await new Promise((r) => setTimeout(r, 500));
  }
}

type B = {
  project: { id: string; selectedStructureId: string | null };
  characters: { id: string; name: string; origin: string }[];
  relationships: { id: string }[];
  structures: { id: string; recommended: boolean; chapters: unknown[] }[];
  chapters: { id: string; actIndex: number; orderIndex: number; title: string }[];
  suggestions: { id: string; kind: string; status: string }[];
};

async function main() {
  console.log(`smoke: ${useStart ? "next start" : "next dev"} :${PORT} (mock, 임시 DB)`);
  await waitReady();
  ok("서버 기동");

  const story = fs.readFileSync("fixtures/stories/02-synopsis.txt", "utf8");
  const { project } = await call<{ project: { id: string } }>("POST", "/api/projects", { title: "스모크 테스트", genre: "판타지 사극", targetLength: "장편 (12장 이상)", tone: "비장함", rawText: story });
  const id = project.id;
  ok(`프로젝트 생성 ${id}`);

  const { runId } = await call<{ runId: string }>("POST", `/api/projects/${id}/analyze`);
  const events = await readRun(runId);
  const last = events.at(-1);
  assert(last?.type === "done", `분석 완료 이벤트 (마지막: ${JSON.stringify(last)})`);
  assert(events.some((e) => e.type === "step" && e.data.step === "extract" && e.data.status !== "failed"), "extract 단계 이벤트");
  ok(`분석 완료 (이벤트 ${events.length}개)`);

  let b = await call<B>("GET", `/api/projects/${id}`);
  assert(b.characters.length >= 3, "인물 3명 이상");
  assert(b.structures.length >= 2 && b.structures.length <= 3, "구조안 2~3개");
  assert(b.structures.filter((s) => s.recommended).length === 1, "추천 구조 1개");
  ok(`결과: 인물 ${b.characters.length}, 관계 ${b.relationships.length}, 구조안 ${b.structures.length}`);

  const rec = b.structures.find((s) => s.recommended)!;
  await call("POST", `/api/projects/${id}/structures/${rec.id}/select`);
  b = await call<B>("GET", `/api/projects/${id}`);
  assert(b.project.selectedStructureId === rec.id, "구조 선택 반영");
  assert(b.chapters.length === rec.chapters.length, "장 생성");
  ok(`구조 선택 → 장 ${b.chapters.length}개`);

  const { character } = await call<{ character: { id: string } }>("POST", `/api/projects/${id}/characters`, { name: "스모크 인물" });
  await call("PATCH", `/api/characters/${character.id}`, { role: "ally", goal: "검증", posX: 10, posY: 20 });
  const { relationship } = await call<{ relationship: { id: string } }>("POST", `/api/projects/${id}/relationships`, { sourceId: character.id, targetId: b.characters[0].id, label: "관계" });
  await call("PATCH", `/api/relationships/${relationship.id}`, { type: "rival", strength: 4, validFrom: 2 });
  await call("POST", `/api/projects/${id}/relationships`, { sourceId: character.id, targetId: character.id, label: "자기" }, [400]);
  ok("인물·관계 추가/수정, 자기 참조 거부(400)");

  const ch0 = b.chapters[0];
  await call("PATCH", `/api/chapters/${ch0.id}`, { title: "수정된 첫 장", tension: 7, characterIds: [character.id] });
  const { chapter } = await call<{ chapter: { id: string } }>("POST", `/api/projects/${id}/chapters`, { actIndex: 0, title: "새 장" });
  const order = [chapter.id, ...b.chapters.filter((c) => c.actIndex === 0).map((c) => c.id)];
  await call("POST", `/api/projects/${id}/chapters/reorder`, { items: order.map((cid, i) => ({ id: cid, actIndex: 0, orderIndex: i })) });
  b = await call<B>("GET", `/api/projects/${id}`);
  assert(b.chapters[0].id === chapter.id, "재정렬 반영");
  assert(b.chapters.find((c) => c.id === ch0.id)?.title === "수정된 첫 장", "장 수정 반영");
  ok("장 수정·추가·재정렬");

  const re = await call<{ runId: string }>("POST", `/api/projects/${id}/regenerate`, { targetType: "chapter", targetIds: [ch0.id], instruction: "긴장감을 높여 줘" });
  const reEvents = await readRun(re.runId);
  assert(reEvents.at(-1)?.type === "done", "재제안 완료");
  b = await call<B>("GET", `/api/projects/${id}`);
  const pending = b.suggestions.filter((s) => s.status === "pending");
  assert(pending.length > 0, "대기 제안 생성");
  const before = b.chapters.length;
  const add = pending.find((s) => s.kind === "chapter_add");
  for (const s of pending) await call("POST", `/api/suggestions/${s.id}/${s === add || s.kind !== "chapter_add" ? "adopt" : "dismiss"}`);
  b = await call<B>("GET", `/api/projects/${id}`);
  assert(b.suggestions.every((s) => s.status !== "pending"), "제안 처리");
  if (add) assert(b.chapters.length === before + 1, "chapter_add 채택 시 장 추가");
  ok(`AI 재제안 → 제안 ${pending.length}개 처리`);

  // ───────── 장 세분화 — 씬 (M12, docs/02 §9) ─────────
  type BS = { scenes: { id: string; chapterId: string; title: string }[]; suggestions: { id: string; kind: string; status: string; targetId: string | null }[]; chapters: { id: string; beat: string }[] };
  await call("POST", `/api/chapters/no-such-chapter/detail`, {}, [404]);
  const de = await call<{ runId: string }>("POST", `/api/chapters/${ch0.id}/detail`, { focus: ["psychology", "setting"], sceneCount: null, change: "minimal", instruction: "" });
  assert((await readRun(de.runId)).at(-1)?.type === "done", "세분화 완료");
  let bs = await call<BS>("GET", `/api/projects/${id}`);
  const dsg = bs.suggestions.find((s) => s.kind === "chapter_detail" && s.status === "pending" && s.targetId === ch0.id);
  assert(dsg && bs.scenes.length === 0, "세분화는 제안으로 도착");
  const beatBefore = bs.chapters.find((c) => c.id === ch0.id)!.beat;
  await call("POST", `/api/suggestions/${dsg.id}/adopt`);
  bs = await call<BS>("GET", `/api/projects/${id}`);
  const mine = bs.scenes.filter((s) => s.chapterId === ch0.id);
  assert(mine.length >= 2, "채택 시 씬 생성");
  assert(bs.chapters.find((c) => c.id === ch0.id)!.beat === beatBefore, "minimal: 비트 유지");
  await call("PATCH", `/api/scenes/${mine[0].id}`, { title: "고친 씬" });
  await call("POST", `/api/chapters/${ch0.id}/scenes/reorder`, { ids: [...mine.map((s) => s.id)].reverse() });
  await call("POST", `/api/chapters/${ch0.id}/scenes/reorder`, { ids: [mine[0].id] }, [400]);
  bs = await call<BS>("GET", `/api/projects/${id}`);
  assert(bs.scenes.filter((s) => s.chapterId === ch0.id).at(-1)?.title === "고친 씬", "씬 수정·재정렬");
  const mdS = await call<string>("GET", `/api/projects/${id}/export?format=md`);
  assert(mdS.includes("씬 1."), "Markdown 에 씬");
  ok(`장 세분화 → 씬 ${mine.length}개 채택·편집`);

  // 씬 이미지 (M13, docs/02 §10.4) — 서버가 mock 으로 떠 있어 실제 제공자를 부르지 않는다
  type Img = { id: string; selected: boolean; width: number; height: number };
  const sid = mine[0].id;
  const i1 = (await call<{ image: Img }>("POST", `/api/scenes/${sid}/images`, undefined, [201])).image;
  const i2 = (await call<{ image: Img }>("POST", `/api/scenes/${sid}/images`, undefined, [201])).image;
  await call("PATCH", `/api/media/${i1.id}`, { selected: true });
  const imgs = (await call<{ images: Img[] }>("GET", `/api/scenes/${sid}/images`)).images;
  assert(imgs.length === 2 && imgs.find((x) => x.selected)?.id === i1.id, "후보 선택");
  const f = await fetch(`${BASE}/api/media/${i1.id}/file`);
  const head = new Uint8Array(await f.arrayBuffer()).slice(0, 4);
  assert(f.status === 200 && f.headers.get("content-type") === "image/png" && head[1] === 0x50, "이미지 파일 응답");
  await call("DELETE", `/api/media/${i2.id}`);
  await call("GET", `/api/media/${i2.id}/file`, undefined, [404]);
  ok("씬 이미지 생성·선택·파일·삭제");

  // 인물 대표 이미지 (§10.6a)
  const cid = (await call<{ characters: { id: string }[] }>("GET", `/api/projects/${id}`)).characters[0].id;
  const look = (await call<{ character: { appearance: string } }>("POST", `/api/characters/${cid}/appearance`)).character;
  assert(look.appearance.length > 0, "외형 자동 작성");
  await call("POST", `/api/characters/no-such/appearance`, undefined, [404]);
  ok("인물 외형 자동 작성");
  const por = (await call<{ image: Img }>("POST", `/api/characters/${cid}/portrait`, undefined, [201])).image;
  const cands = (await call<{ images: Img[] }>("GET", `/api/characters/${cid}/images`)).images;
  assert(cands.some((x) => x.id === por.id), "초상이 대표 후보");
  const chr = (await call<{ character: { refAssetId: string | null } }>("PUT", `/api/characters/${cid}/reference`, { assetId: por.id })).character;
  assert(chr.refAssetId === por.id, "대표 지정");
  await call("PUT", `/api/characters/${cid}/reference`, { assetId: "nope" }, [400]);
  ok("인물 초상·대표 지정");

  const cons = await call<{ issues: { code: string }[] }>("GET", `/api/projects/${id}/consistency`);
  assert(Array.isArray(cons.issues), "일관성 검사 응답");
  ok(`일관성 검사 (이슈 ${cons.issues.length}개)`);

  const md = await call<string>("GET", `/api/projects/${id}/export?format=md`);
  assert(typeof md === "string" && md.includes("# 스모크 테스트") && md.includes(b.chapters[0].title), "Markdown 내보내기");
  const js = await call<B>("GET", `/api/projects/${id}/export?format=json`);
  assert(js.chapters?.length === b.chapters.length, "JSON 내보내기");
  ok("내보내기 (md, json)");

  // ───────── 본문 집필 (M9, docs/02 §6) ─────────
  await call("PUT", `/api/projects/${id}/style`, { pov: "auto", tense: "past", targetCharsPerChapter: 2000, dialogueRatio: "mid", styleNotes: "짧은 문장", avoid: ["갑자기"], useSourceAsSample: false });
  const plan = await call<{ plan: { chapters: number; calls: number } }>("GET", `/api/projects/${id}/write?overwrite=0`);
  assert(plan.plan.chapters === b.chapters.length, "집필 계획 장 수");
  const wr = await call<{ runId: string }>("POST", `/api/projects/${id}/write`, { overwrite: false });
  const wEvents = await readRun(wr.runId);
  assert(wEvents.at(-1)?.type === "done", `집필 완료 (마지막: ${JSON.stringify(wEvents.at(-1))})`);
  type Ov = { chapters: { chapterId: string; current: { id: string; charCount: number } | null; staleReasons: string[] }[]; totals: { written: number; chapters: number } };
  let ov = await call<Ov>("GET", `/api/projects/${id}/manuscripts`);
  assert(ov.totals.written === ov.totals.chapters && ov.totals.chapters === b.chapters.length, "모든 장 원고 작성");
  ok(`전체 집필 → ${ov.totals.written}장, 이벤트 ${wEvents.length}개`);

  const c0 = ov.chapters[0];
  const m0 = await call<{ manuscript: { body: string } }>("GET", `/api/manuscripts/${c0.current!.id}`);
  const ed = await call<{ manuscript: { id: string; origin: string } }>("PUT", `/api/chapters/${c0.chapterId}/manuscript`, { body: m0.manuscript.body + "\n\n스모크 편집 문단.", baseVersionId: c0.current!.id });
  assert(ed.manuscript.origin === "user", "작가 편집 버전");
  await call("PUT", `/api/chapters/${c0.chapterId}/manuscript`, { body: "충돌", baseVersionId: c0.current!.id }, [409]);
  await call("PATCH", `/api/chapters/${c0.chapterId}`, { summary: "스모크로 바꾼 요약" });
  ov = await call<Ov>("GET", `/api/projects/${id}/manuscripts`);
  assert(ov.chapters[0].staleReasons.includes("card"), "카드 변경 → 갱신 필요");
  ok("원고 편집 저장, 오래된 버전 저장 거부(409), 갱신 필요 표시");

  const rw = await call<{ runId: string }>("POST", `/api/chapters/${c0.chapterId}/rewrite`, { instruction: "더 극적으로", range: { start: 0, end: 20 }, baseVersionId: ed.manuscript.id });
  const rwEvents = await readRun(rw.runId);
  assert(rwEvents.at(-1)?.type === "done", "구간 다시 쓰기 완료");
  const vers = await call<{ currentId: string; versions: { id: string; kind: string }[] }>("GET", `/api/chapters/${c0.chapterId}/manuscripts`);
  assert(vers.currentId === ed.manuscript.id && vers.versions[0].kind === "rewrite", "다시 쓰기는 새 버전, 현재 유지");
  await call("POST", `/api/manuscripts/${vers.versions[0].id}/current`);
  ok(`구간 다시 쓰기 → 버전 ${vers.versions.length}개, 현재로 지정`);

  const mmd = await call<string>("GET", `/api/projects/${id}/export?format=manuscript-md`);
  assert(mmd.includes(`1장 ${b.chapters[0].title}`) && mmd.includes("(다시 쓴 구간)"), "원고 Markdown 내보내기");
  const mtxt = await call<string>("GET", `/api/projects/${id}/export?format=manuscript-txt`);
  assert(!mtxt.includes("###") && mtxt.includes(b.chapters.at(-1)!.title), "원고 TXT 내보내기");
  const backup = await call<{ manuscripts: unknown[]; style: { targetCharsPerChapter: number } }>("GET", `/api/projects/${id}/export?format=json`);
  assert(backup.manuscripts.length >= b.chapters.length && backup.style.targetCharsPerChapter === 2000, "JSON 백업에 원고·문체 포함");
  ok("원고 내보내기 (md, txt, json 백업)");

  // 이어 만들기 (M10, docs/02 §7)
  await call("POST", `/api/projects/${id}/derive`, { mode: "expand", chapterId: "nope" }, [400]);
  const sq = await call<{ runId: string }>("POST", `/api/projects/${id}/derive`, { mode: "sequel", instruction: "다음 목적지로" });
  const sqEnd = (await readRun(sq.runId)).at(-1);
  assert(sqEnd?.type === "done" && typeof sqEnd.data.newProjectId === "string", "후속편 초안 완료");
  const seqId = sqEnd.data.newProjectId as string;
  type B2 = { project: { lineage: { mode: string; sourceProjectId: string } | null }; story: { rawText: string } | null; characters: unknown[]; derivatives: { id: string }[] };
  const sb = await call<B2>("GET", `/api/projects/${seqId}`);
  assert(sb.project.lineage?.mode === "sequel" && sb.project.lineage.sourceProjectId === id && (sb.story?.rawText.length ?? 0) > 800, "후속편 계보·초안");
  assert(sb.characters.length === b.characters.length, "후속편 인물 이어받기");
  const ex = await call<{ runId: string }>("POST", `/api/projects/${id}/derive`, { mode: "expand", chapterId: b.chapters[0].id, targetLength: "중편" });
  const exEnd = (await readRun(ex.runId)).at(-1);
  assert(exEnd?.type === "done", "장 확장 초안 완료");
  const src = await call<B2>("GET", `/api/projects/${id}`);
  assert(src.derivatives.length === 2 && src.derivatives[0].id === seqId, "원작에 이어지는 작품 2편");
  const an = await call<{ runId: string }>("POST", `/api/projects/${seqId}/analyze`);
  assert((await readRun(an.runId)).at(-1)?.type === "done", "후속편 분석");
  ok("이어 만들기: 후속편·장 확장 → 새 프로젝트 초안, 계보, 후속편 분석");

  await call("POST", `/api/projects/${id}/analyze`, {}, [409]);
  await call("POST", `/api/projects/${id}/structures/${rec.id}/select`, {}, [409]);
  ov = await call<Ov>("GET", `/api/projects/${id}/manuscripts`);
  assert(ov.totals.written === b.chapters.length, "보호: 원고 유지");
  await call("POST", `/api/projects/${id}/structures/${rec.id}/select`, { discardManuscripts: true });
  ov = await call<Ov>("GET", `/api/projects/${id}/manuscripts`);
  assert(ov.totals.written === 0, "확인 후 구조 재선택 → 원고 삭제");
  ok("원고 보호: 재분석·구조 재선택 409, 확인 시 진행");

  const list = await call<{ projects: { id: string; stage: string }[] }>("GET", "/api/projects");
  assert(list.projects.find((p) => p.id === id)?.stage === "workspace", "대시보드 단계 표시");
  ok("대시보드 목록");

  for (const page of ["/", "/new", `/projects/${id}/structures`, `/projects/${id}?view=graph`, `/projects/${id}?view=manuscript`, "/settings"]) await call("GET", page);
  ok("화면 6개 응답 200");

  await call("DELETE", `/api/projects/${id}`);
  await call("GET", `/api/projects/${id}`, undefined, [404]);
  ok("프로젝트 삭제");
}

function stop() {
  if (server.exitCode === null) {
    if (process.platform === "win32" && server.pid) spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    else server.kill("SIGTERM");
  }
  setTimeout(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* 잠금 무시 */
    }
  }, 1500);
}

main()
  .then(() => {
    console.log(`smoke 통과 (${step}단계)`);
    stop();
    setTimeout(() => process.exit(0), 2000);
  })
  .catch((e) => {
    console.error(`\nsmoke 실패: ${(e as Error).message}`);
    console.error("--- 서버 로그(끝 2000자) ---\n" + serverLog.slice(-2000));
    stop();
    setTimeout(() => process.exit(1), 2000);
  });
