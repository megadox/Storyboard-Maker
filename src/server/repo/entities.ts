import { getDb, j, now, pj, uid, transaction } from "../db";
import type {
  Act,
  Chapter,
  Character,
  Origin,
  Relationship,
  Role,
  RelType,
  StoryEvent,
  Structure,
  StructureChapterDraft,
  Suggestion,
  SuggestionKind,
  TemplateType,
} from "@/lib/types";
import { PALETTE, ROLE_COLOR } from "@/lib/labels";
import type { DetailPayload } from "@/lib/types";
import { replaceChapterScenes } from "./scenes";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => (v == null ? null : Number(v));

function touch(projectId: string) {
  getDb().prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(now(), projectId);
}

// ───────── Characters ─────────
export function mapCharacter(r: Row): Character {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    name: s(r.name),
    aliases: pj<string[]>(r.aliases_json, []),
    role: s(r.role) as Role,
    goal: s(r.goal),
    flaw: s(r.flaw),
    arc: s(r.arc),
    description: s(r.description),
    appearance: s(r.appearance),
    refAssetId: r.ref_asset_id ? s(r.ref_asset_id) : null,
    color: s(r.color),
    origin: s(r.origin) as Origin,
    posX: n(r.pos_x),
    posY: n(r.pos_y),
  };
}

export function listCharacters(projectId: string): Character[] {
  return (getDb().prepare("SELECT * FROM characters WHERE project_id = ? ORDER BY created_at, rowid").all(projectId) as Row[]).map(mapCharacter);
}

export function getCharacter(id: string): Character | null {
  const r = getDb().prepare("SELECT * FROM characters WHERE id = ?").get(id) as Row | undefined;
  return r ? mapCharacter(r) : null;
}

export function defaultColor(role: Role, index: number) {
  return role !== "other" && role !== "traitor" && role !== "power" ? ROLE_COLOR[role].main : PALETTE[index % PALETTE.length];
}

export function createCharacter(projectId: string, c: Partial<Character> & { name: string }, origin: Origin = "user"): Character {
  const id = c.id ?? uid();
  const count = (getDb().prepare("SELECT COUNT(*) AS n FROM characters WHERE project_id = ?").get(projectId) as { n: number }).n;
  const role = c.role ?? "other";
  getDb()
    .prepare(
      `INSERT INTO characters (id, project_id, name, aliases_json, role, goal, flaw, arc, description, appearance, color, origin, pos_x, pos_y, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, projectId, c.name, j(c.aliases ?? []), role, c.goal ?? "", c.flaw ?? "", c.arc ?? "", c.description ?? "", c.appearance ?? "", c.color ?? defaultColor(role, count), origin, c.posX ?? null, c.posY ?? null, now());
  touch(projectId);
  return getCharacter(id)!;
}

const CHAR_FIELDS: Record<string, string> = { name: "name", role: "role", goal: "goal", flaw: "flaw", arc: "arc", description: "description", appearance: "appearance", color: "color", posX: "pos_x", posY: "pos_y" };

export function updateCharacter(id: string, patch: Partial<Character>): Character | null {
  const cur = getCharacter(id);
  if (!cur) return null;
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, col] of Object.entries(CHAR_FIELDS)) {
    if (k in patch) {
      sets.push(`${col} = ?`);
      vals.push((patch as Record<string, string | number | null>)[k]);
    }
  }
  if (patch.aliases) {
    sets.push("aliases_json = ?");
    vals.push(j(patch.aliases));
  }
  if (sets.length) getDb().prepare(`UPDATE characters SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  touch(cur.projectId);
  return getCharacter(id);
}

export function deleteCharacter(id: string) {
  const cur = getCharacter(id);
  if (!cur) return false;
  transaction(() => {
    const db = getDb();
    db.prepare("DELETE FROM characters WHERE id = ?").run(id);
    for (const ch of listChapters(cur.projectId)) {
      if (ch.characterIds.includes(id) || ch.povCharacterId === id) {
        updateChapter(ch.id, { characterIds: ch.characterIds.filter((x) => x !== id), povCharacterId: ch.povCharacterId === id ? null : ch.povCharacterId });
      }
    }
    touch(cur.projectId);
  });
  return true;
}

// ───────── Relationships ─────────
function mapRel(r: Row): Relationship {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    sourceId: s(r.source_id),
    targetId: s(r.target_id),
    type: s(r.type) as RelType,
    label: s(r.label),
    direction: s(r.direction) as "one" | "both",
    strength: Number(r.strength),
    note: s(r.note),
    evidence: s(r.evidence),
    validFrom: n(r.valid_from),
    validTo: n(r.valid_to),
    hidden: Number(r.hidden) === 1,
    origin: s(r.origin) as Origin,
  };
}

export function listRelationships(projectId: string): Relationship[] {
  return (getDb().prepare("SELECT * FROM relationships WHERE project_id = ? ORDER BY rowid").all(projectId) as Row[]).map(mapRel);
}

export function getRelationship(id: string) {
  const r = getDb().prepare("SELECT * FROM relationships WHERE id = ?").get(id) as Row | undefined;
  return r ? mapRel(r) : null;
}

export function createRelationship(projectId: string, r: Partial<Relationship> & { sourceId: string; targetId: string }, origin: Origin = "user") {
  const id = uid();
  getDb()
    .prepare(
      `INSERT INTO relationships (id, project_id, source_id, target_id, type, label, direction, strength, note, evidence, valid_from, valid_to, hidden, origin)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, projectId, r.sourceId, r.targetId, r.type ?? "other", r.label ?? "관계", r.direction ?? "both", r.strength ?? 3, r.note ?? "", r.evidence ?? "", r.validFrom ?? null, r.validTo ?? null, r.hidden ? 1 : 0, origin);
  touch(projectId);
  return getRelationship(id)!;
}

const REL_FIELDS: Record<string, string> = { type: "type", label: "label", direction: "direction", strength: "strength", note: "note", evidence: "evidence", validFrom: "valid_from", validTo: "valid_to", sourceId: "source_id", targetId: "target_id" };

export function updateRelationship(id: string, patch: Partial<Relationship>) {
  const cur = getRelationship(id);
  if (!cur) return null;
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, col] of Object.entries(REL_FIELDS)) {
    if (k in patch) {
      sets.push(`${col} = ?`);
      vals.push((patch as Record<string, string | number | null>)[k]);
    }
  }
  if ("hidden" in patch) {
    sets.push("hidden = ?");
    vals.push(patch.hidden ? 1 : 0);
  }
  if (sets.length) getDb().prepare(`UPDATE relationships SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  touch(cur.projectId);
  return getRelationship(id);
}

export function deleteRelationship(id: string) {
  const cur = getRelationship(id);
  if (!cur) return false;
  getDb().prepare("DELETE FROM relationships WHERE id = ?").run(id);
  touch(cur.projectId);
  return true;
}

// ───────── Structures ─────────
function mapStructure(r: Row): Structure {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    templateType: s(r.template_type) as TemplateType,
    title: s(r.title),
    reason: s(r.reason),
    recommended: Number(r.recommended) === 1,
    acts: pj<Act[]>(r.acts_json, []),
    chapters: pj<StructureChapterDraft[]>(r.chapters_json, []),
    createdAt: s(r.created_at),
  };
}

export function listStructures(projectId: string): Structure[] {
  return (getDb().prepare("SELECT * FROM structures WHERE project_id = ? ORDER BY recommended DESC, created_at, rowid").all(projectId) as Row[]).map(mapStructure);
}

export function getStructure(id: string) {
  const r = getDb().prepare("SELECT * FROM structures WHERE id = ?").get(id) as Row | undefined;
  return r ? mapStructure(r) : null;
}

export function createStructure(projectId: string, st: Omit<Structure, "id" | "projectId" | "createdAt">) {
  const id = uid();
  getDb()
    .prepare("INSERT INTO structures (id, project_id, template_type, title, reason, recommended, acts_json, chapters_json, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, projectId, st.templateType, st.title, st.reason, st.recommended ? 1 : 0, j(st.acts), j(st.chapters), now());
  return getStructure(id)!;
}

/** 구조 선택: 기존 장을 지우고 후보의 장을 실제 장으로 만든다 (F4). */
export function selectStructure(projectId: string, structureId: string) {
  const st = getStructure(structureId);
  if (!st || st.projectId !== projectId) return null;
  transaction(() => {
    const db = getDb();
    db.prepare("DELETE FROM chapters WHERE project_id = ?").run(projectId);
    const orderByAct = new Map<number, number>();
    const chapterIds: string[] = [];
    for (const c of st.chapters) {
      const order = orderByAct.get(c.actIndex) ?? 0;
      orderByAct.set(c.actIndex, order + 1);
      const ch = createChapter(projectId, { ...c, orderIndex: order, structureId }, "ai");
      chapterIds.push(ch.id);
      for (const evId of c.eventIds ?? []) db.prepare("UPDATE events SET chapter_id = ? WHERE id = ?").run(ch.id, evId);
    }
    db.prepare("UPDATE projects SET selected_structure_id = ?, updated_at = ? WHERE id = ?").run(structureId, now(), projectId);
  });
  return listChapters(projectId);
}

// ───────── Chapters ─────────
function mapChapter(r: Row): Chapter {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    structureId: r.structure_id ? s(r.structure_id) : null,
    actIndex: Number(r.act_index),
    orderIndex: Number(r.order_index),
    title: s(r.title),
    summary: s(r.summary),
    purpose: s(r.purpose),
    beat: s(r.beat),
    tension: Number(r.tension),
    povCharacterId: r.pov_character_id ? s(r.pov_character_id) : null,
    characterIds: pj<string[]>(r.character_ids_json, []),
    origin: s(r.origin) as Origin,
    currentManuscriptId: r.current_manuscript_id ? s(r.current_manuscript_id) : null,
  };
}

export function listChapters(projectId: string): Chapter[] {
  return (getDb().prepare("SELECT * FROM chapters WHERE project_id = ? ORDER BY act_index, order_index, rowid").all(projectId) as Row[]).map(mapChapter);
}

export function getChapter(id: string) {
  const r = getDb().prepare("SELECT * FROM chapters WHERE id = ?").get(id) as Row | undefined;
  return r ? mapChapter(r) : null;
}

export function createChapter(projectId: string, c: Partial<Chapter> & { actIndex: number }, origin: Origin = "user") {
  const id = uid();
  const order =
    c.orderIndex ??
    (getDb().prepare("SELECT COALESCE(MAX(order_index), -1) + 1 AS n FROM chapters WHERE project_id = ? AND act_index = ?").get(projectId, c.actIndex) as { n: number }).n;
  getDb()
    .prepare(
      `INSERT INTO chapters (id, project_id, structure_id, act_index, order_index, title, summary, purpose, beat, tension, pov_character_id, character_ids_json, origin)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, projectId, c.structureId ?? null, c.actIndex, order, c.title ?? "새 장", c.summary ?? "", c.purpose ?? "", c.beat ?? "", clampT(c.tension ?? 5), c.povCharacterId ?? null, j(c.characterIds ?? []), origin);
  touch(projectId);
  return getChapter(id)!;
}

const clampT = (t: number) => Math.max(0, Math.min(10, Number.isFinite(t) ? t : 5));

const CH_FIELDS: Record<string, string> = { actIndex: "act_index", orderIndex: "order_index", title: "title", summary: "summary", purpose: "purpose", beat: "beat", povCharacterId: "pov_character_id" };

export function updateChapter(id: string, patch: Partial<Chapter>) {
  const cur = getChapter(id);
  if (!cur) return null;
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  for (const [k, col] of Object.entries(CH_FIELDS)) {
    if (k in patch) {
      sets.push(`${col} = ?`);
      vals.push((patch as Record<string, string | number | null>)[k]);
    }
  }
  if ("tension" in patch) {
    sets.push("tension = ?");
    vals.push(clampT(Number(patch.tension)));
  }
  if (patch.characterIds) {
    sets.push("character_ids_json = ?");
    vals.push(j(patch.characterIds));
  }
  if (sets.length) getDb().prepare(`UPDATE chapters SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  touch(cur.projectId);
  return getChapter(id);
}

export function deleteChapter(id: string) {
  const cur = getChapter(id);
  if (!cur) return false;
  transaction(() => {
    getDb().prepare("DELETE FROM chapters WHERE id = ?").run(id);
    getDb().prepare("UPDATE events SET chapter_id = NULL WHERE chapter_id = ?").run(id);
    normalizeOrder(cur.projectId);
  });
  return true;
}

export function reorderChapters(projectId: string, items: { id: string; actIndex: number; orderIndex: number }[]) {
  transaction(() => {
    const stmt = getDb().prepare("UPDATE chapters SET act_index = ?, order_index = ? WHERE id = ? AND project_id = ?");
    for (const it of items) stmt.run(it.actIndex, it.orderIndex, it.id, projectId);
    normalizeOrder(projectId);
  });
  return listChapters(projectId);
}

/** 막별 order_index를 0..n-1 로 다시 매긴다. */
function normalizeOrder(projectId: string) {
  const byAct = new Map<number, Chapter[]>();
  for (const c of listChapters(projectId)) byAct.set(c.actIndex, [...(byAct.get(c.actIndex) ?? []), c]);
  const stmt = getDb().prepare("UPDATE chapters SET order_index = ? WHERE id = ?");
  for (const list of byAct.values()) list.forEach((c, i) => c.orderIndex !== i && stmt.run(i, c.id));
  touch(projectId);
}

// ───────── Events ─────────
function mapEvent(r: Row): StoryEvent {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    title: s(r.title),
    summary: s(r.summary),
    chapterId: r.chapter_id ? s(r.chapter_id) : null,
    characterIds: pj<string[]>(r.character_ids_json, []),
    location: s(r.location),
    evidence: s(r.evidence),
  };
}

export function listEvents(projectId: string): StoryEvent[] {
  return (getDb().prepare("SELECT * FROM events WHERE project_id = ? ORDER BY rowid").all(projectId) as Row[]).map(mapEvent);
}

export function createEvent(projectId: string, e: Omit<StoryEvent, "id" | "projectId"> & { id?: string }) {
  const id = e.id ?? uid();
  getDb()
    .prepare("INSERT INTO events (id, project_id, title, summary, chapter_id, character_ids_json, location, evidence) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, projectId, e.title, e.summary, e.chapterId, j(e.characterIds), e.location, e.evidence);
  return id;
}

// ───────── Suggestions ─────────
function mapSuggestion(r: Row): Suggestion {
  return {
    id: s(r.id),
    projectId: s(r.project_id),
    kind: s(r.kind) as SuggestionKind,
    targetId: r.target_id ? s(r.target_id) : null,
    payload: pj<Record<string, unknown>>(r.payload_json, {}),
    rationale: s(r.rationale),
    status: s(r.status) as Suggestion["status"],
    createdAt: s(r.created_at),
  };
}

export function listSuggestions(projectId: string, status?: Suggestion["status"]): Suggestion[] {
  const rows = status
    ? getDb().prepare("SELECT * FROM suggestions WHERE project_id = ? AND status = ? ORDER BY created_at DESC, rowid DESC").all(projectId, status)
    : getDb().prepare("SELECT * FROM suggestions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC").all(projectId);
  return (rows as Row[]).map(mapSuggestion);
}

export function getSuggestion(id: string) {
  const r = getDb().prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as Row | undefined;
  return r ? mapSuggestion(r) : null;
}

export function createSuggestion(projectId: string, sg: { kind: SuggestionKind; targetId: string | null; payload: Record<string, unknown>; rationale: string }) {
  const id = uid();
  getDb()
    .prepare("INSERT INTO suggestions (id, project_id, kind, target_id, payload_json, rationale, status, created_at) VALUES (?,?,?,?,?,?, 'pending', ?)")
    .run(id, projectId, sg.kind, sg.targetId, j(sg.payload), sg.rationale, now());
  return getSuggestion(id)!;
}

export function setSuggestionStatus(id: string, status: Suggestion["status"]) {
  getDb().prepare("UPDATE suggestions SET status = ? WHERE id = ?").run(status, id);
  return getSuggestion(id);
}

/** 채택 대상(장)이 지워진 제안 */
export class SuggestionTargetMissing extends Error {
  constructor() {
    super("제안 대상 장이 지워졌습니다");
  }
}

/** 제안 채택: 페이로드를 실제 엔티티에 적용 (F12). */
export function adoptSuggestion(id: string) {
  const sg = getSuggestion(id);
  if (!sg || sg.status !== "pending") return null;
  return transaction(() => {
    const p = sg.payload as Record<string, unknown>;
    if (sg.kind === "chapter_add") {
      const chapter = p.chapter as Partial<Chapter>;
      const after = p.afterChapterId ? getChapter(String(p.afterChapterId)) : null;
      const chapters = listChapters(sg.projectId);
      const actIndex = after?.actIndex ?? chapters.at(-1)?.actIndex ?? 0;
      const created = createChapter(sg.projectId, { ...chapter, actIndex, orderIndex: 9999, structureId: after?.structureId ?? null }, "ai");
      const inAct = listChapters(sg.projectId).filter((c) => c.actIndex === actIndex && c.id !== created.id);
      const pos = after ? inAct.findIndex((c) => c.id === after.id) + 1 : inAct.length;
      inAct.splice(pos, 0, created);
      reorderChapters(sg.projectId, inAct.map((c, i) => ({ id: c.id, actIndex, orderIndex: i })));
    } else if (sg.kind === "chapter_update" && sg.targetId) {
      updateChapter(sg.targetId, p.chapter as Partial<Chapter>);
    } else if (sg.kind === "character_update" && sg.targetId) {
      updateCharacter(sg.targetId, p.character as Partial<Character>);
    } else if (sg.kind === "chapter_detail" && sg.targetId) {
      // 장 세분화 채택 (docs/02 §9.3): 기존 씬 대체 + 장 비트·목적·긴장도만 갱신
      const ch = getChapter(sg.targetId);
      if (!ch) throw new SuggestionTargetMissing();
      const d = sg.payload as unknown as DetailPayload;
      replaceChapterScenes(sg.projectId, ch.id, d.scenes, "ai");
      updateChapter(ch.id, { beat: d.chapter.beat, purpose: d.chapter.purpose, tension: d.chapter.tension });
    } else if (sg.kind === "relationship_add") {
      createRelationship(sg.projectId, p.relationship as Relationship, "ai");
    }
    return setSuggestionStatus(id, "adopted");
  });
}

/** 재분석 전 AI 출처 데이터 정리. user 출처는 보존 (docs/02 §3). */
export function clearAiData(projectId: string) {
  transaction(() => {
    const db = getDb();
    db.prepare("DELETE FROM relationships WHERE project_id = ? AND origin = 'ai'").run(projectId);
    db.prepare("DELETE FROM characters WHERE project_id = ? AND origin = 'ai'").run(projectId);
    db.prepare("DELETE FROM events WHERE project_id = ?").run(projectId);
    db.prepare("DELETE FROM structures WHERE project_id = ?").run(projectId);
    db.prepare("DELETE FROM chapters WHERE project_id = ?").run(projectId);
    db.prepare("DELETE FROM suggestions WHERE project_id = ? AND status = 'pending'").run(projectId);
    db.prepare("UPDATE projects SET selected_structure_id = NULL WHERE id = ?").run(projectId);
  });
}
