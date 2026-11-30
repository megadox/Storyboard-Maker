/** API 입력 스키마 (zod). */
import { z } from "zod";
import { FOCUSES, REL_TYPES, ROLES, TEMPLATES } from "@/lib/schemas";
import { PROVIDER_IDS, type ProviderId } from "@/lib/types";

const providerId = z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]]);
const override = z.object({ provider: providerId.optional(), model: z.string().max(100).optional() }).nullable();

export const ProjectCreate = z.object({
  title: z.string().trim().min(1).max(100),
  genre: z.string().max(40).default(""),
  targetLength: z.string().max(40).default(""),
  tone: z.string().max(40).default(""),
  rawText: z.string().max(200_000).optional(),
  providerOverride: override.optional(),
});

export const ProjectPatch = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  genre: z.string().max(40).optional(),
  targetLength: z.string().max(40).optional(),
  tone: z.string().max(40).optional(),
  logline: z.string().max(500).optional(),
  rawText: z.string().max(200_000).optional(),
  providerOverride: override.optional(),
});

export const CharacterInput = z.object({
  name: z.string().trim().min(1).max(60),
  role: z.enum(ROLES).optional(),
  goal: z.string().max(500).optional(),
  flaw: z.string().max(500).optional(),
  arc: z.string().max(500).optional(),
  description: z.string().max(2000).optional(),
  appearance: z.string().max(600).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  aliases: z.array(z.string().max(60)).max(20).optional(),
  posX: z.number().nullable().optional(),
  posY: z.number().nullable().optional(),
});
export const CharacterPatch = CharacterInput.partial();

const chapterNo = z.number().int().min(1).max(999).nullable();
export const RelationshipInput = z.object({
  sourceId: z.string().min(1),
  targetId: z.string().min(1),
  type: z.enum(REL_TYPES).optional(),
  label: z.string().max(40).optional(),
  direction: z.enum(["one", "both"]).optional(),
  strength: z.number().int().min(1).max(5).optional(),
  note: z.string().max(1000).optional(),
  evidence: z.string().max(1000).optional(),
  validFrom: chapterNo.optional(),
  validTo: chapterNo.optional(),
  hidden: z.boolean().optional(),
});
export const RelationshipPatch = RelationshipInput.partial();

export const ChapterInput = z.object({
  actIndex: z.number().int().min(0).max(20),
  title: z.string().max(200).optional(),
  summary: z.string().max(5000).optional(),
  purpose: z.string().max(500).optional(),
  beat: z.string().max(100).optional(),
  tension: z.number().min(0).max(10).optional(),
  povCharacterId: z.string().nullable().optional(),
  characterIds: z.array(z.string()).max(200).optional(),
});
export const ChapterPatch = ChapterInput.partial();

export const ReorderInput = z.object({
  items: z.array(z.object({ id: z.string(), actIndex: z.number().int().min(0), orderIndex: z.number().int().min(0) })).max(500),
});

export const RegenerateInput = z.object({
  targetType: z.enum(["chapter", "character"]),
  targetIds: z.array(z.string()).min(1).max(20),
  instruction: z.string().max(1000).default(""),
});

export const MoreStructuresInput = z.object({ template: z.enum(TEMPLATES).nullable().optional() });

export const SettingsInput = z.object({
  defaultProvider: providerId,
  models: z.record(z.string(), z.string().max(100)),
  stepProviders: z.record(z.string(), z.object({ provider: providerId.optional(), model: z.string().max(100).optional() })),
  cli: z.object({ concurrency: z.number(), retries: z.number(), timeoutSec: z.number(), writeTimeoutSec: z.number().optional() }),
  image: z.object({ provider: z.string().max(20), model: z.string().max(100), timeoutSec: z.number(), style: z.string().max(600) }).partial().optional(),
});

export const MediaPatch = z.object({ selected: z.literal(true) });
export const CharacterRefInput = z.object({ assetId: z.string().max(64).nullable() });

export const KeyInput = z.object({ provider: z.enum(["claude-api", "openai", "gemini"]), key: z.string().max(400) });

// ───────── 본문 집필 (docs/02 §6) ─────────
export const WriteInput = z.object({
  chapterIds: z.array(z.string()).max(500).optional(),
  overwrite: z.boolean().default(false),
  instruction: z.string().max(1000).default(""),
});

export const ManuscriptEditInput = z.object({
  body: z.string().max(200_000),
  baseVersionId: z.string().nullable(),
});

export const RewriteRangeInput = z.object({
  instruction: z.string().max(1000).default(""),
  range: z.object({ start: z.number().int().min(0), end: z.number().int().min(1) }),
  baseVersionId: z.string().nullable().optional(),
});

export const StyleInput = z.object({
  pov: z.enum(["auto", "first", "thirdLimited", "thirdOmniscient"]),
  tense: z.enum(["past", "present"]),
  targetCharsPerChapter: z.number().int().min(1000).max(30000),
  dialogueRatio: z.enum(["low", "mid", "high"]),
  styleNotes: z.string().max(1000),
  avoid: z.array(z.string().trim().min(1).max(50)).max(30),
  useSourceAsSample: z.boolean(),
});

// ───────── 이어 만들기 (docs/02 §7.5) ─────────
export const DeriveInput = z.object({
  mode: z.enum(["expand", "sequel"]),
  chapterId: z.string().max(100).nullable().optional(),
  title: z.string().trim().max(100).optional(),
  targetLength: z.string().max(40).optional(),
  instruction: z.string().max(1000).default(""),
});

// ───────── 장 세분화 — 씬 (docs/02 §9.3) ─────────
const focus = z.enum(FOCUSES);
export const DetailInput = z.object({
  focus: z.array(focus).min(1).max(4).default(["psychology", "setting", "narrative"]),
  sceneCount: z.number().int().min(2).max(8).nullable().default(null),
  change: z.enum(["minimal", "some"]).default("minimal"),
  instruction: z.string().max(1000).default(""),
  source: z.enum(["card", "manuscript"]).default("card"),
});

export const SceneInput = z.object({
  title: z.string().max(100).optional(),
  summary: z.string().max(3000).optional(),
  psychology: z.string().max(3000).optional(),
  setting: z.string().max(3000).optional(),
  narrative: z.string().max(3000).optional(),
  expression: z.string().max(300).optional(),
  imageMode: z.enum(["auto", "scenery", "small"]).optional(),
  focus: z.array(focus).max(4).optional(),
  tension: z.number().min(0).max(10).optional(),
  povCharacterId: z.string().nullable().optional(),
  characterIds: z.array(z.string()).max(200).optional(),
});

export const SceneReorderInput = z.object({ ids: z.array(z.string()).max(100) });

/** 장 전체를 지우는 작업(재분석·구조 재선택)의 원고 보호 (docs/02 §6.1) */
export const DiscardInput = z.object({ discardManuscripts: z.boolean().optional() });
