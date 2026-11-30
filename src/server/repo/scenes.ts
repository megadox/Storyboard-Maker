/** 장 세분화 — 씬 리포지토리 (D17, docs/02 §9.1). SQL은 여기와 db.ts 에만. */
import { getDb, j, now, pj, transaction, uid } from "../db";
import { IMAGE_MODES, type ImageMode, type Origin, type Scene, type SceneFocus } from "@/lib/types";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));
const clampT = (t: number) => Math.max(0, Math.min(10, Number.isFinite(t) ? t : 5));

function mapScene(r: Row): Scene {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    chapterId: s(r.chapter_id),
    orderIndex: Number(r.order_index),
    title: s(r.title),
    summary: s(r.summary),
    psychology: s(r.psychology),
    setting: s(r.setting),
    narrative: s(r.narrative),
    expression: s(r.expression),
    imageMode: (IMAGE_MODES as readonly string[]).includes(s(r.image_mode)) ? (s(r.image_mode) as ImageMode) : "auto",
    focus: pj<SceneFocus[]>(r.focus_json, []),
    tension: Number(r.tension),
    povCharacterId: r.pov_character_id ? s(r.pov_character_id) : null,
    characterIds: pj<string[]>(r.character_ids_json, []),
    origin: s(r.origin) as Origin,
  };
}

/** 프로젝트 전체 씬: 장 순서(막 → 장 순서) → 씬 순서 */
export function listProjectScenes(projectId: string): Scene[] {
  return (
    getDb()
      .prepare(
        `SELECT s.* FROM chapter_scenes s JOIN chapters c ON c.id = s.chapter_id
         WHERE s.project_id = ? ORDER BY c.act_index, c.order_index, c.rowid, s.order_index, s.rowid`,
      )
      .all(projectId) as Row[]
  ).map(mapScene);
}

export function listChapterScenes(chapterId: string): Scene[] {
  return (getDb().prepare("SELECT * FROM chapter_scenes WHERE chapter_id = ? ORDER BY order_index, rowid").all(chapterId) as Row[]).map(mapScene);
}

export function getScene(id: string): Scene | null {
  const r = getDb().prepare("SELECT * FROM chapter_scenes WHERE id = ?").get(id) as Row | undefined;
  return r ? mapScene(r) : null;
}

export type SceneDraft = Partial<Omit<Scene, "id" | "projectId" | "chapterId" | "orderIndex" | "origin">>;

function insertScene(projectId: string, chapterId: string, order: number, d: SceneDraft, origin: Origin) {
  const id = uid();
  const t = now();
  getDb()
    .prepare(
      `INSERT INTO chapter_scenes (id, project_id, chapter_id, order_index, title, summary, psychology, setting, narrative, focus_json, tension, pov_character_id, character_ids_json, origin, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, projectId, chapterId, order, d.title ?? "새 씬", d.summary ?? "", d.psychology ?? "", d.setting ?? "", d.narrative ?? "", j(d.focus ?? []), clampT(d.tension ?? 5), d.povCharacterId ?? null, j(d.characterIds ?? []), origin, t, t);
  return id;
}

function touch(projectId: string) {
  getDb().prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(now(), projectId);
}

/** 장 끝에 씬 하나 추가 */
export function addScene(projectId: string, chapterId: string, d: SceneDraft, origin: Origin = "user"): Scene {
  const n = (getDb().prepare("SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM chapter_scenes WHERE chapter_id = ?").get(chapterId) as { n: number }).n;
  const id = insertScene(projectId, chapterId, n, d, origin);
  touch(projectId);
  return getScene(id)!;
}

/** 장의 씬을 모두 바꾼다 (제안 채택). 호출자가 트랜잭션 안에서 부를 수 있다 */
export function replaceChapterScenes(projectId: string, chapterId: string, drafts: SceneDraft[], origin: Origin = "ai"): Scene[] {
  return transaction(() => {
    getDb().prepare("DELETE FROM chapter_scenes WHERE chapter_id = ?").run(chapterId);
    drafts.forEach((d, i) => insertScene(projectId, chapterId, i, d, origin));
    touch(projectId);
    return listChapterScenes(chapterId);
  });
}

const FIELDS: Record<string, string> = { title: "title", summary: "summary", psychology: "psychology", setting: "setting", narrative: "narrative", expression: "expression", imageMode: "image_mode", povCharacterId: "pov_character_id" };

export function updateScene(id: string, patch: SceneDraft): Scene | null {
  const cur = getScene(id);
  if (!cur) return null;
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, col] of Object.entries(FIELDS)) {
    if (k in patch) {
      sets.push(`${col} = ?`);
      vals.push((patch as Record<string, string | null>)[k] ?? (k === "povCharacterId" ? null : ""));
    }
  }
  if ("tension" in patch) {
    sets.push("tension = ?");
    vals.push(clampT(Number(patch.tension)));
  }
  if (patch.focus) {
    sets.push("focus_json = ?");
    vals.push(j(patch.focus));
  }
  if (patch.characterIds) {
    sets.push("character_ids_json = ?");
    vals.push(j(patch.characterIds));
  }
  if (sets.length) {
    sets.push("updated_at = ?");
    vals.push(now());
    getDb().prepare(`UPDATE chapter_scenes SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    touch(cur.projectId);
  }
  return getScene(id);
}

function normalize(chapterId: string) {
  const stmt = getDb().prepare("UPDATE chapter_scenes SET order_index = ? WHERE id = ?");
  listChapterScenes(chapterId).forEach((sc, i) => sc.orderIndex !== i && stmt.run(i, sc.id));
}

export function deleteScene(id: string): boolean {
  const cur = getScene(id);
  if (!cur) return false;
  transaction(() => {
    getDb().prepare("DELETE FROM chapter_scenes WHERE id = ?").run(id);
    normalize(cur.chapterId);
    touch(cur.projectId);
  });
  return true;
}

export function clearChapterScenes(chapterId: string): number {
  const r = getDb().prepare("DELETE FROM chapter_scenes WHERE chapter_id = ?").run(chapterId);
  return Number(r.changes);
}

/** ids 는 그 장의 씬 전부를 원하는 순서로. 맞지 않으면 false */
export function reorderScenes(chapterId: string, ids: string[]): Scene[] | null {
  const cur = listChapterScenes(chapterId);
  if (ids.length !== cur.length || new Set(ids).size !== ids.length || !ids.every((id) => cur.some((c) => c.id === id))) return null;
  return transaction(() => {
    const stmt = getDb().prepare("UPDATE chapter_scenes SET order_index = ? WHERE id = ?");
    ids.forEach((id, i) => stmt.run(i, id));
    return listChapterScenes(chapterId);
  });
}
