/** 원고 버전·문체 설정 저장소 (D11·D12, docs/02 §6.1). SQL 은 여기에만. */
import { getDb, j, now, pj, uid, transaction } from "../db";
import type { Manuscript, ManuscriptKind, ManuscriptMeta, Origin, StyleSettings } from "@/lib/types";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));

/** 공백 포함 글자 수 (코드 포인트 기준) */
export const countChars = (body: string) => Array.from(body).length;

const META_COLS = "id, project_id, chapter_id, version, summary, end_state, char_count, origin, kind, instruction, context_hash, deviations_json, provider, model, job_id, created_at, updated_at";

function mapMeta(r: Row): ManuscriptMeta {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    chapterId: s(r.chapter_id),
    version: Number(r.version),
    summary: s(r.summary),
    endState: s(r.end_state),
    charCount: Number(r.char_count),
    origin: s(r.origin) as Origin,
    kind: s(r.kind) as ManuscriptKind,
    instruction: s(r.instruction),
    contextHash: s(r.context_hash),
    deviations: pj<string[]>(r.deviations_json, []),
    provider: s(r.provider),
    model: s(r.model),
    jobId: r.job_id ? s(r.job_id) : null,
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
  };
}

export function getManuscript(id: string): Manuscript | null {
  const r = getDb().prepare("SELECT * FROM manuscripts WHERE id = ?").get(id) as Row | undefined;
  return r ? { ...mapMeta(r), body: s(r.body) } : null;
}

export function getManuscriptMeta(id: string): ManuscriptMeta | null {
  const r = getDb().prepare(`SELECT ${META_COLS} FROM manuscripts WHERE id = ?`).get(id) as Row | undefined;
  return r ? mapMeta(r) : null;
}

/** 장의 버전 목록(최신 먼저, 본문 제외) */
export function listChapterVersions(chapterId: string): ManuscriptMeta[] {
  return (getDb().prepare(`SELECT ${META_COLS} FROM manuscripts WHERE chapter_id = ? ORDER BY version DESC`).all(chapterId) as Row[]).map(mapMeta);
}

/** 프로젝트 전체 버전(본문 제외) */
export function listProjectVersionMetas(projectId: string): ManuscriptMeta[] {
  return (getDb().prepare(`SELECT ${META_COLS} FROM manuscripts WHERE project_id = ? ORDER BY chapter_id, version`).all(projectId) as Row[]).map(mapMeta);
}

/** 프로젝트 전체 버전(본문 포함) — JSON 백업용 */
export function listProjectManuscripts(projectId: string): Manuscript[] {
  return (getDb().prepare("SELECT * FROM manuscripts WHERE project_id = ? ORDER BY chapter_id, version").all(projectId) as Row[]).map((r) => ({ ...mapMeta(r), body: s(r.body) }));
}

export function countManuscripts(projectId: string): { versions: number; chapters: number } {
  const r = getDb().prepare("SELECT COUNT(*) AS v, COUNT(DISTINCT chapter_id) AS c FROM manuscripts WHERE project_id = ?").get(projectId) as { v: number; c: number };
  return { versions: Number(r.v), chapters: Number(r.c) };
}

export function getCurrentManuscript(chapterId: string): Manuscript | null {
  const r = getDb().prepare("SELECT current_manuscript_id AS m FROM chapters WHERE id = ?").get(chapterId) as { m: string | null } | undefined;
  return r?.m ? getManuscript(r.m) : null;
}

export interface NewManuscript {
  projectId: string;
  chapterId: string;
  body: string;
  summary: string;
  endState: string;
  origin: Origin;
  kind: ManuscriptKind;
  instruction?: string;
  contextHash: string;
  deviations?: string[];
  provider?: string;
  model?: string;
  jobId?: string | null;
}

/** 새 버전 추가. makeCurrent 가 true 면 현재 원고로 지정 */
export function createManuscript(m: NewManuscript, makeCurrent: boolean): Manuscript {
  return transaction(() => {
    const db = getDb();
    const id = uid();
    const t = now();
    const next = (db.prepare("SELECT COALESCE(MAX(version), 0) + 1 AS n FROM manuscripts WHERE chapter_id = ?").get(m.chapterId) as { n: number }).n;
    db.prepare(
      `INSERT INTO manuscripts (id, project_id, chapter_id, version, body, summary, end_state, char_count, origin, kind, instruction, context_hash, deviations_json, provider, model, job_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(id, m.projectId, m.chapterId, next, m.body, m.summary, m.endState, countChars(m.body), m.origin, m.kind, m.instruction ?? "", m.contextHash, j(m.deviations ?? []), m.provider ?? "", m.model ?? "", m.jobId ?? null, t, t);
    if (makeCurrent) setCurrentManuscript(m.chapterId, id);
    db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(t, m.projectId);
    return getManuscript(id)!;
  });
}

/** 같은 버전 본문 갱신 (작가 연속 편집 병합용) */
export function updateManuscriptBody(id: string, body: string) {
  const t = now();
  getDb().prepare("UPDATE manuscripts SET body = ?, char_count = ?, updated_at = ? WHERE id = ?").run(body, countChars(body), t, id);
  const m = getManuscriptMeta(id);
  if (m) getDb().prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(t, m.projectId);
  return getManuscript(id);
}

export function updateManuscriptSummary(id: string, summary: string) {
  getDb().prepare("UPDATE manuscripts SET summary = ?, updated_at = ? WHERE id = ?").run(summary, now(), id);
  return getManuscriptMeta(id);
}

export function setCurrentManuscript(chapterId: string, manuscriptId: string | null) {
  getDb().prepare("UPDATE chapters SET current_manuscript_id = ? WHERE id = ?").run(manuscriptId, chapterId);
}

/** 장의 최신 버전(본문 제외) */
export function latestVersion(chapterId: string): ManuscriptMeta | null {
  const r = getDb().prepare(`SELECT ${META_COLS} FROM manuscripts WHERE chapter_id = ? ORDER BY version DESC LIMIT 1`).get(chapterId) as Row | undefined;
  return r ? mapMeta(r) : null;
}

// ───────── 문체 설정 (D12) ─────────
export function defaultTargetChars(targetLength: string) {
  if (targetLength.startsWith("장편")) return 10000;
  if (targetLength.startsWith("중편")) return 8000;
  if (targetLength.startsWith("단편")) return 5000;
  if (targetLength.startsWith("웹소설")) return 5500;
  return 6000;
}

export function defaultStyle(targetLength: string): StyleSettings {
  return { pov: "auto", tense: "past", targetCharsPerChapter: defaultTargetChars(targetLength), dialogueRatio: "mid", styleNotes: "", avoid: [], useSourceAsSample: false };
}

export function getStyle(projectId: string): StyleSettings {
  const r = getDb().prepare("SELECT style_json, target_length FROM projects WHERE id = ?").get(projectId) as { style_json: string | null; target_length: string } | undefined;
  const base = defaultStyle(r?.target_length ?? "");
  return { ...base, ...pj<Partial<StyleSettings>>(r?.style_json, {}) };
}

export function saveStyle(projectId: string, style: StyleSettings) {
  getDb().prepare("UPDATE projects SET style_json = ?, updated_at = ? WHERE id = ?").run(j(style), now(), projectId);
  return getStyle(projectId);
}
