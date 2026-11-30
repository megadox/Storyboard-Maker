import { selectedSceneImages } from "./media";
import { getDb, j, now, pj, uid } from "../db";
import type { DerivativeRef, Lineage, Project, ProjectBundle, ProjectSummary, Story } from "@/lib/types";
import { listChapters, listCharacters, listEvents, listRelationships, listStructures, listSuggestions } from "./entities";
import { listProjectScenes } from "./scenes";

type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));

function mapProject(r: Row): Project {
  return {
    id: s(r.id),
    title: s(r.title),
    genre: s(r.genre),
    targetLength: s(r.target_length),
    tone: s(r.tone),
    logline: s(r.logline),
    selectedStructureId: r.selected_structure_id ? s(r.selected_structure_id) : null,
    providerOverride: pj(r.provider_override_json, null),
    lineage: pj<Lineage | null>(r.lineage_json, null),
    createdAt: s(r.created_at),
    updatedAt: s(r.updated_at),
  };
}

export function getProject(id: string): Project | null {
  const r = getDb().prepare("SELECT * FROM projects WHERE id = ?").get(id) as Row | undefined;
  return r ? mapProject(r) : null;
}

export function createProject(p: { title: string; genre?: string; targetLength?: string; tone?: string; logline?: string; providerOverride?: Project["providerOverride"]; lineage?: Lineage | null }): Project {
  const id = uid();
  const t = now();
  getDb()
    .prepare("INSERT INTO projects (id, title, genre, target_length, tone, logline, provider_override_json, lineage_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, p.title, p.genre ?? "", p.targetLength ?? "", p.tone ?? "", p.logline ?? "", p.providerOverride ? j(p.providerOverride) : null, p.lineage ? j(p.lineage) : null, t, t);
  return getProject(id)!;
}

/** 이 프로젝트를 원작으로 하는 프로젝트들, 생성순 (docs/02 §7.1) */
export function listDerivatives(sourceProjectId: string): DerivativeRef[] {
  const rows = getDb()
    .prepare("SELECT id, title, lineage_json, selected_structure_id, (SELECT COUNT(*) FROM structures s WHERE s.project_id = projects.id) AS n FROM projects WHERE lineage_json IS NOT NULL AND json_extract(lineage_json, '$.sourceProjectId') = ? ORDER BY created_at, rowid")
    .all(sourceProjectId) as Row[];
  return rows.map((r) => {
    const l = pj<Lineage>(r.lineage_json, null as never);
    const stage = r.selected_structure_id ? "workspace" : Number(r.n) > 0 ? "analyzed" : "draft";
    return { id: s(r.id), title: s(r.title), mode: l.mode, chapterNo: l.chapterNo, stage };
  });
}

export function updateProject(id: string, patch: Partial<Pick<Project, "title" | "genre" | "targetLength" | "tone" | "logline" | "providerOverride">>) {
  const map: Record<string, string> = { title: "title", genre: "genre", targetLength: "target_length", tone: "tone", logline: "logline" };
  const sets: string[] = [];
  const vals: (string | null)[] = [];
  for (const [k, col] of Object.entries(map)) {
    if (k in patch) {
      sets.push(`${col} = ?`);
      vals.push(String((patch as Record<string, unknown>)[k] ?? ""));
    }
  }
  if ("providerOverride" in patch) {
    sets.push("provider_override_json = ?");
    vals.push(patch.providerOverride ? j(patch.providerOverride) : null);
  }
  sets.push("updated_at = ?");
  vals.push(now());
  getDb().prepare(`UPDATE projects SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  return getProject(id);
}

export function deleteProject(id: string) {
  return getDb().prepare("DELETE FROM projects WHERE id = ?").run(id).changes > 0;
}

export function addStory(projectId: string, rawText: string): Story {
  const prev = getLatestStory(projectId);
  if (prev && prev.rawText === rawText) return prev;
  const id = uid();
  getDb()
    .prepare("INSERT INTO stories (id, project_id, raw_text, synopsis, version, created_at) VALUES (?,?,?,'',?,?)")
    .run(id, projectId, rawText, (prev?.version ?? 0) + 1, now());
  return getLatestStory(projectId)!;
}

export function setSynopsis(storyId: string, synopsis: string) {
  getDb().prepare("UPDATE stories SET synopsis = ? WHERE id = ?").run(synopsis, storyId);
}

export function getLatestStory(projectId: string): Story | null {
  const r = getDb().prepare("SELECT * FROM stories WHERE project_id = ? ORDER BY version DESC LIMIT 1").get(projectId) as Row | undefined;
  if (!r) return null;
  return { id: s(r.id), projectId: s(r.project_id), rawText: s(r.raw_text), synopsis: s(r.synopsis), version: Number(r.version), createdAt: s(r.created_at) };
}

export function getProjectBundle(id: string): ProjectBundle | null {
  const project = getProject(id);
  if (!project) return null;
  const stats = getDb()
    .prepare("SELECT COALESCE(SUM(duration_ms),0) AS d, GROUP_CONCAT(DISTINCT provider) AS p FROM ai_jobs WHERE project_id = ? AND kind = 'analyze' AND run_id = (SELECT run_id FROM ai_jobs WHERE project_id = ? AND kind='analyze' ORDER BY created_at DESC LIMIT 1)")
    .get(id, id) as { d: number; p: string | null };
  return {
    project,
    story: getLatestStory(id),
    characters: listCharacters(id),
    relationships: listRelationships(id),
    structures: listStructures(id),
    chapters: listChapters(id),
    events: listEvents(id),
    scenes: listProjectScenes(id),
    sceneImages: selectedSceneImages(id),
    suggestions: listSuggestions(id),
    stats: { totalDurationMs: Number(stats?.d ?? 0), providers: (stats?.p ?? "").split(",").filter(Boolean) },
    sourceExists: project.lineage ? !!getProject(project.lineage.sourceProjectId) : false,
    derivatives: listDerivatives(id),
  };
}

export function listProjectSummaries(): ProjectSummary[] {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM projects ORDER BY updated_at DESC").all() as Row[];
  return rows.map((r) => {
    const p = mapProject(r);
    const count = (sql: string) => (db.prepare(sql).get(p.id) as { n: number }).n;
    const chapters = listChapters(p.id);
    const structCount = count("SELECT COUNT(*) AS n FROM structures WHERE project_id = ?");
    const st = p.selectedStructureId ? (db.prepare("SELECT title FROM structures WHERE id = ?").get(p.selectedStructureId) as { title: string } | undefined) : undefined;
    return {
      id: p.id,
      title: p.title,
      genre: p.genre,
      targetLength: p.targetLength,
      structureTitle: st?.title ?? null,
      chapterCount: chapters.length,
      characterCount: count("SELECT COUNT(*) AS n FROM characters WHERE project_id = ?"),
      relationshipCount: count("SELECT COUNT(*) AS n FROM relationships WHERE project_id = ?"),
      pendingSuggestions: count("SELECT COUNT(*) AS n FROM suggestions WHERE project_id = ? AND status = 'pending'"),
      tensions: chapters.map((c) => c.tension),
      stage: p.selectedStructureId ? "workspace" : structCount > 0 ? "analyzed" : "draft",
      lineage: p.lineage,
      updatedAt: p.updatedAt,
    };
  });
}
