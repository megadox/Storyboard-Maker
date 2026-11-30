import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { MIGRATIONS } from "./migrations";

/** migrated: 이 연결에 적용한 마이그레이션 수 */
type Cache = { path: string; db: DatabaseSync; migrated: number } | undefined;
const g = globalThis as unknown as { __storyboardDb?: Cache };

export function dbPath() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.STORYBOARD_DB_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "storyboard.db"));
}

export function getDb(): DatabaseSync {
  const p = dbPath();
  if (g.__storyboardDb && g.__storyboardDb.path === p) {
    // 개발 서버는 연결을 globalThis 에 캐시한 채 HMR 로 새 코드를 받는다.
    // 새 마이그레이션이 추가됐으면 재시작 없이 여기서 적용한다.
    // 이 필드가 생기기 전에 캐시된 연결(migrated 없음)도 여기로 온다
    if (!(g.__storyboardDb.migrated >= MIGRATIONS.length)) {
      migrate(g.__storyboardDb.db);
      g.__storyboardDb.migrated = MIGRATIONS.length;
    }
    return g.__storyboardDb.db;
  }
  if (g.__storyboardDb) g.__storyboardDb.db.close();
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(p), { recursive: true });
  const db = new DatabaseSync(/*turbopackIgnore: true*/ p);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  migrate(db);
  g.__storyboardDb = { path: p, db, migrated: MIGRATIONS.length };
  return db;
}

export function closeDb() {
  if (g.__storyboardDb) {
    g.__storyboardDb.db.close();
    g.__storyboardDb = undefined;
  }
}

function migrate(db: DatabaseSync) {
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const row = db.prepare("SELECT version FROM schema_version").get() as { version: number } | undefined;
  let current = row?.version ?? 0;
  if (!row) db.prepare("INSERT INTO schema_version (version) VALUES (0)").run();
  for (let i = current; i < MIGRATIONS.length; i++) {
    tx(db, () => {
      db.exec(MIGRATIONS[i]);
      db.prepare("UPDATE schema_version SET version = ?").run(i + 1);
    });
    current = i + 1;
  }
}

/** 동기 트랜잭션. 중첩 호출은 바깥 트랜잭션에 합류한다. */
let depth = 0;
export function tx<T>(db: DatabaseSync, fn: () => T): T {
  if (depth > 0) return fn();
  depth++;
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  } finally {
    depth--;
  }
}

export function transaction<T>(fn: () => T): T {
  return tx(getDb(), fn);
}

export const now = () => new Date().toISOString();
export const uid = () => crypto.randomUUID();
export const j = (v: unknown) => JSON.stringify(v ?? null);
export function pj<T>(s: unknown, fallback: T): T {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
