/**
 * 본문 집필 작업 (A17·A18·A19, docs/02 §6.3~6.4).
 * - 장 번호 순으로 하나씩 쓴다(앞 장 결과가 다음 장 입력이라 병렬 금지).
 * - 목표 분량이 1회 상한을 넘으면 파트로 나눠 이어 쓰고 한 버전으로 저장한다.
 * - 한 장이 실패하면 멈춘다. 이미 쓴 장은 남고, 같은 요청을 다시 보내면 실패한 장부터 이어진다.
 */
import { countSceneBreaks, normalizeSceneBreaks, replaceSegment, rewriteBreakIssue, sceneBreakIssue } from "@/lib/scene-break";
import { callStructured, resolveProvider } from "../ai/call";
import { resummarizePrompt, rewritePrompt, writePrompt } from "../ai/prompts";
import { AiError, cancelledError } from "../ai/types";
import { badRequest, notFound } from "../http";
import { uid } from "../db";
import { getChapter } from "../repo/entities";
import { countChars, createManuscript, getCurrentManuscript, getManuscript, updateManuscriptSummary } from "../repo/manuscripts";
import { conflict, contextFor, loadProjectWriteData, type ProjectWriteData } from "../manuscripts";
import { activeRun, emit, openRun, runSignal } from "./events";
import { tailAtSentence } from "./write-context";
import type { Chapter, Manuscript, WritePlan } from "@/lib/types";

/** 1회 집필 상한(자) — 01 미결 사항 기본값 */
export const WRITE_PART_MAX = 6000;
/** 분량 검증: 목표의 50% 미만이면 재시도, 150% 초과는 허용하되 알림 */
export const MIN_LENGTH_RATIO = 0.5;
export const MAX_LENGTH_RATIO = 1.5;
/** 구간 다시 쓰기 시 앞뒤로 보여 줄 글자 수 */
export const REWRITE_SURROUND = 500;

export interface WriteRequest {
  chapterIds?: string[];
  overwrite?: boolean;
  instruction?: string;
}

export function partTargets(target: number): number[] {
  const n = Math.max(1, Math.ceil(target / WRITE_PART_MAX));
  return Array.from({ length: n }, () => Math.round(target / n));
}

export function lengthIssue(body: string, target: number): string | null {
  const n = countChars(body);
  return n < target * MIN_LENGTH_RATIO ? `분량 부족: ${n}자/목표 ${target}자. 목표 분량에 맞게 장면을 더 충분히 써 주세요.` : null;
}

function selectTargets(data: ProjectWriteData, req: WriteRequest) {
  if (data.chapters.length === 0) throw conflict("장이 없습니다. 구조안을 먼저 고르거나 플롯보드에서 장을 추가하세요.");
  const selected = req.chapterIds?.length ? data.chapters.filter((c) => req.chapterIds!.includes(c.id)) : data.chapters;
  if (!selected.length) throw badRequest("집필할 장을 찾지 못했습니다");
  const targets = req.overwrite ? selected : selected.filter((c) => !c.currentManuscriptId);
  return { selected, targets };
}

export function planWrite(projectId: string, req: WriteRequest): WritePlan {
  const data = loadProjectWriteData(projectId);
  const { selected, targets } = selectTargets(data, req);
  const parts = partTargets(data.style.targetCharsPerChapter).length;
  const { provider, model } = resolveProvider("write", data.project);
  return { chapters: targets.length, skipped: selected.length - targets.length, calls: targets.length * parts, estChars: targets.length * data.style.targetCharsPerChapter, provider, model };
}

function ensureIdle(projectId: string) {
  const w = activeRun(projectId, "write");
  if (w) throw conflict(`이미 집필 작업이 진행 중입니다 (작업 ${w})`);
  if (activeRun(projectId)) throw conflict("분석 또는 재제안 작업이 진행 중입니다. 끝난 뒤 다시 시도하세요.");
}

export function startWrite(projectId: string, req: WriteRequest): { runId: string; plan: WritePlan } {
  ensureIdle(projectId);
  const plan = planWrite(projectId, req);
  const data = loadProjectWriteData(projectId);
  const { selected } = selectTargets(data, req);
  const runId = uid();
  openRun(runId, projectId, "write");
  void runWrite(projectId, runId, selected.map((c) => c.id), req);
  return { runId, plan };
}

async function runWrite(projectId: string, runId: string, chapterIds: string[], req: WriteRequest) {
  const signal = runSignal(runId);
  let written = 0;
  let skipped = 0;
  let currentChapter: { id: string; no: number } | null = null;
  try {
    for (const chapterId of chapterIds) {
      if (signal?.aborted) throw cancelledError();
      // 앞 장이 방금 쓰였으므로 매 장마다 다시 읽는다
      const data = loadProjectWriteData(projectId);
      const idx = data.chapters.findIndex((c) => c.id === chapterId);
      if (idx < 0) {
        emit(runId, { type: "step", data: { step: "write", status: "skipped", chapterId, detail: "장이 삭제됨" } });
        skipped++;
        continue;
      }
      const ch = data.chapters[idx];
      currentChapter = { id: ch.id, no: idx + 1 };
      if (!req.overwrite && ch.currentManuscriptId) {
        emit(runId, { type: "step", data: { step: "write", status: "skipped", chapterId, chapterNo: idx + 1, detail: "이미 원고가 있음" } });
        skipped++;
        continue;
      }
      await writeChapter(data, ch, runId, req.instruction ?? "", !req.overwrite, signal);
      written++;
    }
    emit(runId, { type: "done", data: { projectId, summary: { written, skipped } } });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
    emit(runId, { type: "step", data: { step: "write", status: "failed", detail: err.message, chapterId: currentChapter?.id, chapterNo: currentChapter?.no } });
    emit(runId, { type: "error", data: { code: err.code, message: err.message, step: "write", chapterId: currentChapter?.id } });
  }
}

/** 장 하나를 (파트로 나눠) 쓰고 새 버전으로 저장 */
export async function writeChapter(data: ProjectWriteData, ch: Chapter, runId: string, instruction: string, useCache: boolean, signal?: AbortSignal): Promise<Manuscript> {
  const ctx = contextFor(data, ch.id);
  const targets = partTargets(data.style.targetCharsPerChapter);
  const base = { step: "write" as const, chapterId: ch.id, chapterNo: ctx.chapterNo, parts: targets.length };
  emit(runId, { type: "step", data: { ...base, status: "running", part: 1, detail: ctx.prevMissing ? "앞 장 원고 없음 — 카드 요약 사용" : undefined } });

  /** 씬이 N개면 구분선 N-1개. 씬이 하나 이하인 장은 검사하지 않는다 */
  const needBreaks = ctx.sceneCount > 1 ? ctx.sceneCount - 1 : null;
  let usedBreaks = 0;
  const bodies: string[] = [];
  const summaries: string[] = [];
  const deviations = new Set<string>();
  let last: { summary: string; endState: string } = { summary: "", endState: "" };
  let provider = "";
  let model = "";
  let cachedAll = true;
  for (let i = 0; i < targets.length; i++) {
    if (signal?.aborted) throw cancelledError();
    if (i > 0) emit(runId, { type: "step", data: { ...base, status: "running", part: i + 1 } });
    const previousParts = i > 0 ? { tail: tailAtSentence(bodies.join("\n\n")), summaries } : null;
    const p = writePrompt(ctx, data.style, { index: i, total: targets.length, targetChars: targets[i], previousParts, usedBreaks }, instruction);
    const remaining = needBreaks === null ? null : Math.max(0, needBreaks - usedBreaks);
    const r = await callStructured({
      project: data.project, runId, kind: "write", step: "write", ...p, useCache, signal,
      validate: (d) => lengthIssue(d.body, targets[i]),
      prefer: remaining === null ? undefined : (d) => sceneBreakIssue(d.body, remaining, { first: i === 0, last: i === targets.length - 1 }),
    });
    bodies.push(r.data.body.trim());
    usedBreaks += countSceneBreaks(r.data.body);
    summaries.push(r.data.summary);
    r.data.deviations.forEach((d) => deviations.add(d));
    last = { summary: r.data.summary, endState: r.data.endState };
    provider = r.provider;
    model = r.model;
    cachedAll &&= r.cached;
  }
  if (signal?.aborted) throw cancelledError();
  const body = normalizeSceneBreaks(bodies.join("\n\n"));
  // 원고가 비어 있던 장만 바로 현재 원고로 (docs/02 §6 원칙). 실행 중에 작가가 써 넣었을 수도 있어 다시 읽는다.
  const fresh = getChapter(ch.id);
  const makeCurrent = !fresh?.currentManuscriptId;
  const m = createManuscript(
    { projectId: data.project.id, chapterId: ch.id, body, summary: last.summary, endState: last.endState, origin: "ai", kind: "write", instruction, contextHash: ctx.contextHash, deviations: [...deviations], provider, model, jobId: runId },
    makeCurrent,
  );
  const total = data.style.targetCharsPerChapter;
  const over = m.charCount > total * MAX_LENGTH_RATIO ? `목표보다 깁니다 (${m.charCount.toLocaleString()}자 / 목표 ${total.toLocaleString()}자)` : undefined;
  const breaks = countSceneBreaks(body);
  const breakNote = needBreaks !== null && breaks !== needBreaks ? `씬 구분선이 맞지 않습니다 (${breaks}개 / 필요 ${needBreaks}개). 원고에서 ＊ 줄을 직접 고쳐 주세요` : undefined;
  const detail = [over, breakNote].filter(Boolean).join(" · ") || undefined;
  emit(runId, { type: "partial", data: { manuscript: { id: m.id, chapterId: ch.id, version: m.version, charCount: m.charCount, current: makeCurrent } } });
  emit(runId, { type: "step", data: { ...base, status: cachedAll ? "cached" : "done", detail, counts: { chars: m.charCount, version: m.version } } });
  return m;
}

// ───────── 구간 다시 쓰기 (A19) ─────────

export interface RewriteRequest {
  instruction: string;
  range: { start: number; end: number };
  baseVersionId?: string | null;
}

export function startRewrite(chapterId: string, req: RewriteRequest): { runId: string } {
  const ch = getChapter(chapterId);
  if (!ch) throw notFound("장");
  const cur = getCurrentManuscript(chapterId);
  if (!cur) throw badRequest("다시 쓸 원고가 없습니다");
  if (req.baseVersionId && req.baseVersionId !== cur.id) throw conflict("원고가 바뀌었습니다. 새로고침 후 다시 시도하세요.");
  const { start, end } = req.range;
  if (!(start >= 0 && end > start && end <= cur.body.length)) throw badRequest("다시 쓸 구간이 올바르지 않습니다");
  ensureIdle(ch.projectId);
  const runId = uid();
  openRun(runId, ch.projectId, "write");
  void runRewrite(ch.projectId, runId, ch, cur, req);
  return { runId };
}

async function runRewrite(projectId: string, runId: string, ch: Chapter, cur: Manuscript, req: RewriteRequest) {
  const signal = runSignal(runId);
  const { start, end } = req.range;
  try {
    const data = loadProjectWriteData(projectId);
    const ctx = contextFor(data, ch.id);
    emit(runId, { type: "step", data: { step: "rewrite", status: "running", chapterId: ch.id, chapterNo: ctx.chapterNo } });
    const segment = cur.body.slice(start, end);
    const p = rewritePrompt(ctx, data.style, { before: cur.body.slice(Math.max(0, start - REWRITE_SURROUND), start), segment, after: cur.body.slice(end, end + REWRITE_SURROUND), instruction: req.instruction });
    const r = await callStructured({ project: data.project, runId, kind: "write", step: "rewrite", ...p, useCache: false, signal, prefer: (d) => rewriteBreakIssue(cur.body, start, end, d.body) });
    const { replacement, body } = replaceSegment(cur.body, start, end, r.data.body);
    const before = countSceneBreaks(cur.body);
    const after = countSceneBreaks(body);
    const detail = after !== before ? `씬 구분선 수가 바뀌었습니다 (장 전체 ${before}개 → ${after}개). 채택한 뒤 원고에서 ＊ 줄을 확인해 주세요` : undefined;
    // 채택 전에는 현재 원고를 바꾸지 않는다 → 새 버전만 만든다
    const m = createManuscript(
      {
        projectId,
        chapterId: ch.id,
        body,
        summary: cur.summary,
        endState: cur.endState,
        origin: "ai",
        kind: "rewrite",
        instruction: req.instruction,
        contextHash: cur.contextHash,
        deviations: r.data.deviations,
        provider: r.provider,
        model: r.model,
        jobId: runId,
      },
      false,
    );
    emit(runId, { type: "partial", data: { manuscript: { id: m.id, chapterId: ch.id, version: m.version, charCount: m.charCount, current: false }, rewrite: { baseId: cur.id, start, end, replacement, note: r.data.summary } } });
    emit(runId, { type: "step", data: { step: "rewrite", status: "done", chapterId: ch.id, chapterNo: ctx.chapterNo, detail } });
    emit(runId, { type: "done", data: { projectId } });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
    emit(runId, { type: "step", data: { step: "rewrite", status: "failed", detail: err.message, chapterId: ch.id } });
    emit(runId, { type: "error", data: { code: err.code, message: err.message, step: "rewrite", chapterId: ch.id } });
  }
}

// ───────── 요약 다시 만들기 ─────────

export async function resummarize(manuscriptId: string) {
  const m = getManuscript(manuscriptId);
  if (!m) throw notFound("원고");
  const data = loadProjectWriteData(m.projectId);
  const idx = data.chapters.findIndex((c) => c.id === m.chapterId);
  if (idx < 0) throw notFound("장");
  const p = resummarizePrompt(idx + 1, data.chapters[idx].title, m.body);
  const r = await callStructured({ project: data.project, runId: uid(), kind: "write", step: "summarize", ...p });
  return updateManuscriptSummary(m.id, Array.from(r.data.summary).slice(0, 500).join(""));
}
