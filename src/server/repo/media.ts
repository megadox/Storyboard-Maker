/** 미디어 파일 리포지토리 (D18, docs/02 §10.1). SQL은 여기와 db.ts 에만. 파일 본체는 DB 옆 media/ 폴더. */
import fs from "node:fs";
import path from "node:path";
import { dbPath, getDb, now, transaction, uid } from "../db";
import type { MediaAsset } from "@/lib/types";

type Row = Record<string, unknown>;

/** 미디어 루트: DB 파일과 같은 폴더의 media/ (테스트의 임시 DB 도 따라간다) */
export function mediaRoot() {
  return path.join(/*turbopackIgnore: true*/ path.dirname(dbPath()), "media");
}

const projectDir = (projectId: string) => path.join(/*turbopackIgnore: true*/ mediaRoot(), projectId.replace(/[^\w-]/g, ""));

function mapAsset(r: Row): MediaAsset {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    chapterId: r.chapter_id ? String(r.chapter_id) : null,
    sceneId: r.scene_id ? String(r.scene_id) : null,
    characterId: r.character_id ? String(r.character_id) : null,
    kind: "image",
    mime: String(r.mime),
    bytes: Number(r.bytes),
    width: Number(r.width),
    height: Number(r.height),
    provider: String(r.provider),
    model: String(r.model),
    prompt: String(r.prompt),
    selected: Number(r.selected) === 1,
    createdAt: String(r.created_at),
  };
}

export function getAsset(id: string): MediaAsset | null {
  const r = getDb().prepare("SELECT * FROM media_assets WHERE id = ?").get(id) as Row | undefined;
  return r ? mapAsset(r) : null;
}

/** 파일 절대 경로. 행이 없거나 경로가 미디어 루트를 벗어나면 null */
export function assetFilePath(id: string): string | null {
  const r = getDb().prepare("SELECT path FROM media_assets WHERE id = ?").get(id) as { path: string } | undefined;
  if (!r) return null;
  const root = mediaRoot();
  const abs = path.resolve(/*turbopackIgnore: true*/ root, r.path);
  return abs.startsWith(root + path.sep) ? abs : null;
}

/** 씬의 이미지 (최신순) */
export function listSceneImages(sceneId: string): MediaAsset[] {
  return (getDb().prepare("SELECT * FROM media_assets WHERE scene_id = ? AND kind = 'image' ORDER BY created_at DESC, rowid DESC").all(sceneId) as Row[]).map(mapAsset);
}

/** 프로젝트의 선택된 씬 이미지: sceneId → assetId */
export function selectedSceneImages(projectId: string): Record<string, string> {
  const rows = getDb().prepare("SELECT id, scene_id FROM media_assets WHERE project_id = ? AND kind = 'image' AND selected = 1 AND scene_id IS NOT NULL").all(projectId) as { id: string; scene_id: string }[];
  return Object.fromEntries(rows.map((r) => [r.scene_id, r.id]));
}

export interface NewImage {
  projectId: string;
  chapterId: string | null;
  /** 씬 이미지면 씬, 초상이면 null */
  sceneId: string | null;
  /** 초상이면 그 인물 */
  characterId?: string | null;
  bytes: Buffer;
  width: number;
  height: number;
  provider: string;
  model: string;
  prompt: string;
  promptHash: string;
}

/** 파일을 쓰고 행을 추가한다. 씬 이미지는 새 이미지가 선택되고 그 씬의 다른 후보는 선택 해제 */
export function addSceneImage(a: NewImage): MediaAsset {
  const id = uid();
  const dir = projectDir(a.projectId);
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const rel = path.relative(mediaRoot(), path.join(dir, `${id}.png`)).split(path.sep).join("/");
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, `${id}.png`), a.bytes);
  try {
    transaction(() => {
      const db = getDb();
      if (a.sceneId) db.prepare("UPDATE media_assets SET selected = 0 WHERE scene_id = ?").run(a.sceneId);
      db.prepare(
        `INSERT INTO media_assets (id, project_id, chapter_id, scene_id, character_id, kind, path, mime, bytes, width, height, provider, model, prompt_hash, prompt, selected, created_at)
         VALUES (?,?,?,?,?, 'image', ?, 'image/png', ?,?,?,?,?,?,?,?, ?)`,
      ).run(id, a.projectId, a.chapterId, a.sceneId, a.characterId ?? null, rel, a.bytes.length, a.width, a.height, a.provider, a.model, a.promptHash, a.prompt, a.sceneId ? 1 : 0, now());
    });
  } catch (e) {
    fs.rmSync(/*turbopackIgnore: true*/ path.join(dir, `${id}.png`), { force: true });
    throw e;
  }
  return getAsset(id)!;
}

/** 그 씬에서 이 이미지만 선택 */
export function selectAsset(id: string): MediaAsset | null {
  const a = getAsset(id);
  if (!a) return null;
  transaction(() => {
    if (a.sceneId) getDb().prepare("UPDATE media_assets SET selected = 0 WHERE scene_id = ?").run(a.sceneId);
    getDb().prepare("UPDATE media_assets SET selected = 1 WHERE id = ?").run(id);
  });
  return getAsset(id);
}

export function deleteAsset(id: string): boolean {
  const file = assetFilePath(id);
  const r = transaction(() => {
    getDb().prepare("UPDATE characters SET ref_asset_id = NULL WHERE ref_asset_id = ?").run(id);
    return getDb().prepare("DELETE FROM media_assets WHERE id = ?").run(id);
  });
  if (file) fs.rmSync(/*turbopackIgnore: true*/ file, { force: true });
  return Number(r.changes) > 0;
}

/** 씬당 후보 상한: 넘으면 선택 안 된 가장 오래된 것부터 지운다 */
export function trimSceneImages(sceneId: string, max: number) {
  const list = listSceneImages(sceneId);
  const extra = list.length - max;
  if (extra <= 0) return;
  list
    .filter((a) => !a.selected)
    .slice(-extra)
    .forEach((a) => deleteAsset(a.id));
}

/** 행이 없는 파일(씬·장 cascade 삭제로 남은 것)을 지운다 */
export function pruneProjectMedia(projectId: string): number {
  const dir = projectDir(projectId);
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return 0;
  const known = new Set((getDb().prepare("SELECT path FROM media_assets WHERE project_id = ?").all(projectId) as { path: string }[]).map((r) => path.basename(r.path)));
  let n = 0;
  for (const f of fs.readdirSync(/*turbopackIgnore: true*/ dir)) {
    if (!known.has(f)) {
      fs.rmSync(/*turbopackIgnore: true*/ path.join(dir, f), { force: true });
      n++;
    }
  }
  return n;
}

/** 프로젝트 삭제 시 폴더째 지운다 */
export function removeProjectMedia(projectId: string) {
  fs.rmSync(/*turbopackIgnore: true*/ projectDir(projectId), { recursive: true, force: true });
}

// ───────── 인물 대표 이미지 (docs/02 §10.6a) ─────────

/** 인물의 초상 + 그 인물이 나오는 씬의 이미지 (최신순) */
export function listCharacterImages(characterId: string): MediaAsset[] {
  return (
    getDb()
      .prepare(
        `SELECT m.* FROM media_assets m
         LEFT JOIN chapter_scenes s ON s.id = m.scene_id
         WHERE m.kind = 'image' AND (m.character_id = ?1
           OR s.pov_character_id = ?1
           OR EXISTS (SELECT 1 FROM json_each(s.character_ids_json) WHERE value = ?1))
         ORDER BY m.created_at DESC, m.rowid DESC`,
      )
      .all(characterId) as Row[]
  ).map(mapAsset);
}

/** 대표 지정. 그 인물의 후보가 아니면 false */
export function setCharacterRef(characterId: string, assetId: string | null): boolean {
  if (assetId && !listCharacterImages(characterId).some((a) => a.id === assetId)) return false;
  getDb().prepare("UPDATE characters SET ref_asset_id = ? WHERE id = ?").run(assetId, characterId);
  return true;
}
