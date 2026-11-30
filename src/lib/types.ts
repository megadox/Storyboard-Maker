import type { FOCUSES, ROLES, REL_TYPES, TEMPLATES } from "./schemas";

export type Role = (typeof ROLES)[number];
export type RelType = (typeof REL_TYPES)[number];
export type TemplateType = (typeof TEMPLATES)[number];
export type Origin = "ai" | "user";
export type ProviderId = "claude-cli" | "codex-cli" | "claude-api" | "openai" | "gemini" | "mock";
export const PROVIDER_IDS: ProviderId[] = ["claude-cli", "codex-cli", "claude-api", "openai", "gemini", "mock"];

export type PipelineStep = "preprocess" | "summarize" | "extract" | "relate" | "structure" | "validate" | "render" | "regenerate" | "write" | "rewrite" | "derive" | "detail" | "appearance";
export const ANALYZE_STEPS: PipelineStep[] = ["preprocess", "extract", "relate", "structure", "validate", "render"];

export interface Project {
  id: string;
  title: string;
  genre: string;
  targetLength: string;
  tone: string;
  logline: string;
  selectedStructureId: string | null;
  providerOverride: { provider?: ProviderId; model?: string } | null;
  /** 이어 만들기로 생긴 프로젝트면 원작 정보 (M10, docs/02 §7.1) */
  lineage: Lineage | null;
  createdAt: string;
  updatedAt: string;
}

export type DeriveMode = "expand" | "sequel";

export interface Lineage {
  sourceProjectId: string;
  sourceTitle: string;
  mode: DeriveMode;
  chapterId: string | null;
  chapterNo: number | null;
  chapterTitle: string | null;
  createdAt: string;
}

export interface DerivativeRef {
  id: string;
  title: string;
  mode: DeriveMode;
  chapterNo: number | null;
  stage: "draft" | "analyzed" | "workspace";
}

export interface Story {
  id: string;
  projectId: string;
  rawText: string;
  synopsis: string;
  version: number;
  createdAt: string;
}

export interface Character {
  id: string;
  projectId: string;
  name: string;
  aliases: string[];
  role: Role;
  goal: string;
  flaw: string;
  arc: string;
  description: string;
  /** 외형 시트(이미지용, M13) */
  appearance: string;
  /** 대표 이미지 asset id (M13 §10.6a) */
  refAssetId: string | null;
  color: string;
  origin: Origin;
  posX: number | null;
  posY: number | null;
}

export interface Relationship {
  id: string;
  projectId: string;
  sourceId: string;
  targetId: string;
  type: RelType;
  label: string;
  direction: "one" | "both";
  strength: number;
  note: string;
  evidence: string;
  validFrom: number | null;
  validTo: number | null;
  hidden: boolean;
  origin: Origin;
}

export interface Act {
  index: number;
  name: string;
  ratio: number;
}

export interface StructureChapterDraft {
  actIndex: number;
  title: string;
  summary: string;
  purpose: string;
  beat: string;
  tension: number;
  povCharacterId: string | null;
  characterIds: string[];
  eventIds: string[];
  proposed: boolean;
}

export interface Structure {
  id: string;
  projectId: string;
  templateType: TemplateType;
  title: string;
  reason: string;
  recommended: boolean;
  acts: Act[];
  chapters: StructureChapterDraft[];
  createdAt: string;
}

export interface Chapter {
  id: string;
  projectId: string;
  structureId: string | null;
  actIndex: number;
  orderIndex: number;
  title: string;
  summary: string;
  purpose: string;
  beat: string;
  tension: number;
  povCharacterId: string | null;
  characterIds: string[];
  origin: Origin;
  /** 현재 원고 버전 (M9). null 이면 미작성 */
  currentManuscriptId: string | null;
}

// ───────── 본문 집필 (docs/02 §6) ─────────
export type PovMode = "auto" | "first" | "thirdLimited" | "thirdOmniscient";

export interface StyleSettings {
  pov: PovMode;
  tense: "past" | "present";
  targetCharsPerChapter: number;
  dialogueRatio: "low" | "mid" | "high";
  styleNotes: string;
  avoid: string[];
  useSourceAsSample: boolean;
}

export type ManuscriptKind = "write" | "rewrite" | "edit";

export interface ManuscriptMeta {
  id: string;
  projectId: string;
  chapterId: string;
  version: number;
  summary: string;
  endState: string;
  charCount: number;
  origin: Origin;
  kind: ManuscriptKind;
  instruction: string;
  contextHash: string;
  deviations: string[];
  provider: string;
  model: string;
  jobId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Manuscript extends ManuscriptMeta {
  body: string;
}

/** 원고 상태: 미작성 / 초고(AI) / 수정됨(작가) — 갱신 필요는 staleReasons 로 따로 */
export type ManuscriptStatus = "empty" | "draft" | "edited";
export type StaleReason = "card" | "characters" | "relations" | "prev" | "style";

export interface ChapterManuscriptState {
  chapterId: string;
  chapterNo: number;
  current: ManuscriptMeta | null;
  versionCount: number;
  /** 현재보다 새로 생긴 AI 버전(채택 대기) */
  newerVersionId: string | null;
  status: ManuscriptStatus;
  staleReasons: StaleReason[];
  targetChars: number;
}

export interface ManuscriptOverview {
  style: StyleSettings;
  chapters: ChapterManuscriptState[];
  totals: { written: number; chapters: number; chars: number; targetChars: number };
  activeRunId: string | null;
}

export interface WritePlan {
  chapters: number;
  skipped: number;
  calls: number;
  estChars: number;
  provider: ProviderId;
  model: string;
}

export interface StoryEvent {
  id: string;
  projectId: string;
  title: string;
  summary: string;
  chapterId: string | null;
  characterIds: string[];
  location: string;
  evidence: string;
}

export type SuggestionKind = "chapter_add" | "chapter_update" | "character_update" | "relationship_add" | "chapter_detail";

// ───────── 장 세분화 — 씬 (M12, docs/02 §9) ─────────
export type SceneFocus = (typeof FOCUSES)[number];
export type DetailChange = "minimal" | "some";
/** 세분화 기준: 장 카드(요약) 또는 현재 원고 본문 (§9.7) */
export type DetailSource = "card" | "manuscript";

export const IMAGE_MODES = ["auto", "scenery", "small"] as const;
export type ImageMode = (typeof IMAGE_MODES)[number];

export interface Scene {
  id: string;
  projectId: string;
  chapterId: string;
  orderIndex: number;
  title: string;
  summary: string;
  psychology: string;
  setting: string;
  narrative: string;
  /** 씬 이미지용 표정 지정. 비면 심리·긴장도로 정한다 */
  expression: string;
  /** 씬 이미지 구성: 자동 / 배경만 / 인물 작게 */
  imageMode: ImageMode;
  focus: SceneFocus[];
  tension: number;
  povCharacterId: string | null;
  characterIds: string[];
  origin: Origin;
}

export interface DetailOptions {
  focus: SceneFocus[];
  sceneCount: number | null;
  change: DetailChange;
  instruction: string;
  /** 없으면 card (이전 제안 호환) */
  source?: DetailSource;
}

/** chapter_detail 제안 payload */
export interface DetailPayload {
  options: DetailOptions;
  chapter: { beat: string; purpose: string; tension: number };
  before: { beat: string; purpose: string; tension: number };
  scenes: Omit<Scene, "id" | "projectId" | "chapterId" | "orderIndex" | "origin" | "expression" | "imageMode">[];
  replaces: number;
}

export interface Suggestion {
  id: string;
  projectId: string;
  kind: SuggestionKind;
  targetId: string | null;
  payload: Record<string, unknown>;
  rationale: string;
  status: "pending" | "adopted" | "dismissed";
  createdAt: string;
}

export interface AiJob {
  id: string;
  projectId: string;
  kind: "analyze" | "regenerate" | "write" | "derive" | "detail" | "appearance";
  step: PipelineStep;
  status: "queued" | "running" | "done" | "failed" | "cached";
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  inputHash: string;
  attempts: number;
  error: string | null;
  createdAt: string;
}

export interface ProjectBundle {
  project: Project;
  story: Story | null;
  characters: Character[];
  relationships: Relationship[];
  structures: Structure[];
  chapters: Chapter[];
  events: StoryEvent[];
  /** M12: 장 하위 씬 (장 순서 → order_index 순) */
  scenes: Scene[];
  /** M13: 씬 id → 선택된 이미지 asset id */
  sceneImages: Record<string, string>;
  suggestions: Suggestion[];
  stats: { totalDurationMs: number; providers: string[] };
  /** M10: 원작이 아직 있는지, 이 프로젝트에서 이어진 작품들 */
  sourceExists: boolean;
  derivatives: DerivativeRef[];
}

export interface ProjectSummary {
  id: string;
  title: string;
  genre: string;
  targetLength: string;
  structureTitle: string | null;
  chapterCount: number;
  characterCount: number;
  relationshipCount: number;
  pendingSuggestions: number;
  tensions: number[];
  stage: "draft" | "analyzed" | "workspace";
  lineage: Lineage | null;
  updatedAt: string;
}

export interface Settings {
  defaultProvider: ProviderId;
  models: Record<ProviderId, string>;
  stepProviders: Partial<Record<"summarize" | "extract" | "relate" | "structure" | "regenerate" | "write" | "rewrite" | "derive" | "detail" | "appearance", { provider?: ProviderId; model?: string }>>;
  /** writeTimeoutSec: write·rewrite 단계 제한 시간 (M9) */
  cli: { concurrency: number; retries: number; timeoutSec: number; writeTimeoutSec: number };
  /** 씬 이미지 (M13, docs/02 §10.2) */
  image: ImageSettings;
}

export const IMAGE_PROVIDER_IDS = ["codex-cli", "mock"] as const;
export type ImageProviderId = (typeof IMAGE_PROVIDER_IDS)[number];

export interface ImageSettings {
  provider: ImageProviderId;
  model: string;
  timeoutSec: number;
  /** 화풍 고정문: 모든 이미지 프롬프트 앞에 들어간다 */
  style: string;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  chapterId: string | null;
  sceneId: string | null;
  /** 초상이면 그 인물 */
  characterId: string | null;
  kind: "image";
  mime: string;
  bytes: number;
  width: number;
  height: number;
  provider: string;
  model: string;
  prompt: string;
  selected: boolean;
  createdAt: string;
}

export interface ConsistencyIssue {
  code: string;
  severity: "warn" | "info";
  message: string;
  chapterIds?: string[];
  characterIds?: string[];
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}
