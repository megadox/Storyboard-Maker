/** 추가만 한다. 기존 항목 수정 금지 (docs/04 §6). */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    genre TEXT NOT NULL DEFAULT '',
    target_length TEXT NOT NULL DEFAULT '',
    tone TEXT NOT NULL DEFAULT '',
    logline TEXT NOT NULL DEFAULT '',
    selected_structure_id TEXT,
    provider_override_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE stories (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    raw_text TEXT NOT NULL,
    synopsis TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE characters (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    role TEXT NOT NULL DEFAULT 'other',
    goal TEXT NOT NULL DEFAULT '',
    flaw TEXT NOT NULL DEFAULT '',
    arc TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#5F5E66',
    origin TEXT NOT NULL DEFAULT 'user',
    pos_x REAL,
    pos_y REAL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE relationships (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'other',
    label TEXT NOT NULL DEFAULT '',
    direction TEXT NOT NULL DEFAULT 'both',
    strength INTEGER NOT NULL DEFAULT 3,
    note TEXT NOT NULL DEFAULT '',
    evidence TEXT NOT NULL DEFAULT '',
    valid_from INTEGER,
    valid_to INTEGER,
    hidden INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL DEFAULT 'user'
  );
  CREATE TABLE structures (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    template_type TEXT NOT NULL,
    title TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    recommended INTEGER NOT NULL DEFAULT 0,
    acts_json TEXT NOT NULL,
    chapters_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE chapters (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    structure_id TEXT,
    act_index INTEGER NOT NULL DEFAULT 0,
    order_index INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    purpose TEXT NOT NULL DEFAULT '',
    beat TEXT NOT NULL DEFAULT '',
    tension REAL NOT NULL DEFAULT 5,
    pov_character_id TEXT,
    character_ids_json TEXT NOT NULL DEFAULT '[]',
    origin TEXT NOT NULL DEFAULT 'user'
  );
  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    chapter_id TEXT,
    character_ids_json TEXT NOT NULL DEFAULT '[]',
    location TEXT NOT NULL DEFAULT '',
    evidence TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE suggestions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    target_id TEXT,
    payload_json TEXT NOT NULL,
    rationale TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
  );
  CREATE TABLE ai_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    step TEXT NOT NULL,
    status TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    input_hash TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    output_json TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_jobs_hash ON ai_jobs(input_hash, status);
  CREATE INDEX idx_jobs_run ON ai_jobs(run_id);
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );
  `,
  // 2: 본문 집필 (docs/02 §6.1, M9)
  `
  CREATE TABLE manuscripts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    body TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    end_state TEXT NOT NULL DEFAULT '',
    char_count INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL DEFAULT 'ai',
    kind TEXT NOT NULL DEFAULT 'write',
    instruction TEXT NOT NULL DEFAULT '',
    context_hash TEXT NOT NULL DEFAULT '',
    deviations_json TEXT NOT NULL DEFAULT '[]',
    provider TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    job_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_manuscripts_chapter ON manuscripts(chapter_id, version);
  ALTER TABLE chapters ADD COLUMN current_manuscript_id TEXT;
  ALTER TABLE projects ADD COLUMN style_json TEXT;
  `,
  // 3: 이어 만들기 계보 (docs/02 §7.1, M10)
  `
  ALTER TABLE projects ADD COLUMN lineage_json TEXT;
  `,
  // 4: 장 세분화 — 씬 (docs/02 §9.1, M12)
  `
  CREATE TABLE chapter_scenes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    order_index INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    psychology TEXT NOT NULL DEFAULT '',
    setting TEXT NOT NULL DEFAULT '',
    narrative TEXT NOT NULL DEFAULT '',
    focus_json TEXT NOT NULL DEFAULT '[]',
    tension REAL NOT NULL DEFAULT 5,
    pov_character_id TEXT,
    character_ids_json TEXT NOT NULL DEFAULT '[]',
    origin TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_scenes_chapter ON chapter_scenes(chapter_id, order_index);
  `,
  // 5: 씬 이미지 (docs/02 §10.1, M13)
  `
  CREATE TABLE media_assets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_id TEXT REFERENCES chapters(id) ON DELETE CASCADE,
    scene_id TEXT REFERENCES chapter_scenes(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'image',
    path TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT 'image/png',
    bytes INTEGER NOT NULL DEFAULT 0,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    provider TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    prompt_hash TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL DEFAULT '',
    selected INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_media_scene ON media_assets(scene_id, created_at);
  CREATE INDEX idx_media_project ON media_assets(project_id);
  ALTER TABLE characters ADD COLUMN appearance TEXT NOT NULL DEFAULT '';
  `,
  // 6: 인물 대표 이미지 (docs/02 §10.6a, M13)
  `
  ALTER TABLE characters ADD COLUMN ref_asset_id TEXT;
  ALTER TABLE media_assets ADD COLUMN character_id TEXT REFERENCES characters(id) ON DELETE CASCADE;
  CREATE INDEX idx_media_character ON media_assets(character_id);
  `,
  // 7: 씬 이미지용 표정 지정 (docs/02 §10.3)
  `
  ALTER TABLE chapter_scenes ADD COLUMN expression TEXT NOT NULL DEFAULT '';
  `,
  // 8: 씬 이미지 구성 — auto | scenery(배경만) | small(인물 작게) (docs/02 §10.3)
  `
  ALTER TABLE chapter_scenes ADD COLUMN image_mode TEXT NOT NULL DEFAULT 'auto';
  `,
];
