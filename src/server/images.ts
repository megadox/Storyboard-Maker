/** 씬 이미지 (M13, docs/02 §10). 프롬프트 조립(순수) + 생성 서비스. */
import crypto from "node:crypto";
import fs from "node:fs";
import { getImageProvider } from "./ai/providers";
import { callStructured } from "./ai/call";
import { appearancePrompt } from "./ai/prompts";
import { uid } from "./db";
import { getChapter, getCharacter, listCharacters, updateCharacter } from "./repo/entities";
import { getProject } from "./repo/projects";
import { ROLE_LABEL } from "@/lib/labels";
import { getScene } from "./repo/scenes";
import { getSettings } from "./repo/settings";
import { addSceneImage, assetFilePath, getAsset, pruneProjectMedia, setCharacterRef, trimSceneImages } from "./repo/media";
import { badRequest, conflictError, notFound } from "./http";
import type { Character, MediaAsset, Scene } from "@/lib/types";

export const IMAGE_ASPECT = "16:9";
export const PROMPT_MAX = 2000;
export const MAX_CANDIDATES = 8;
/** 씬 이미지에 첨부하는 인물 참조 최대 수 */
export const MAX_REFS = 3;

export interface ImagePromptInput {
  style: string;
  aspect: string;
  chapterTitle: string;
  scene: Pick<Scene, "title" | "summary" | "setting" | "povCharacterId" | "characterIds"> & Partial<Pick<Scene, "psychology" | "expression" | "tension" | "orderIndex" | "imageMode">>;
  characters: Pick<Character, "id" | "name" | "appearance" | "description">[];
  /** 인물 id → 참조 이미지 번호(1부터). 첨부된 인물만 */
  refs?: Record<string, number>;
}

/** 씬에 나오는 인물 중 대표 이미지가 있는 인물: 시점 인물 먼저, 최대 MAX_REFS (§10.6a) */
export function pickReferences(scene: Pick<Scene, "povCharacterId" | "characterIds">, characters: Pick<Character, "id" | "refAssetId">[]): { characterId: string; assetId: string }[] {
  const byId = new Map(characters.map((c) => [c.id, c]));
  const ids = [...new Set([...(scene.povCharacterId ? [scene.povCharacterId] : []), ...scene.characterIds])];
  return ids
    .map((id) => byId.get(id))
    .filter((c): c is Pick<Character, "id" | "refAssetId"> & { refAssetId: string } => !!c?.refAssetId)
    .slice(0, MAX_REFS)
    .map((c) => ({ characterId: c.id, assetId: c.refAssetId }));
}

/** 긴장도별 구도 후보. 같은 장 안에서 씬 순서대로 돌려 각도가 겹치지 않게 한다 (§10.3) */
export const SHOTS = {
  high: ["Close-up on the faces, low camera angle", "Mid shot with a tilted (Dutch) angle and strong motion", "Extreme close-up on eyes and hands"],
  mid: ["Medium shot over one character's shoulder", "Medium-wide shot from the side, characters in profile", "Two-shot at eye level from a slight high angle"],
  low: ["Wide establishing shot, characters small in the environment", "Long shot from behind the characters", "High-angle wide shot looking down on the place"],
} as const;

/** 심리·표정 지정이 없을 때 긴장도로 정하는 기본 표정 */
export function defaultExpression(tension = 5): string {
  if (tension >= 7) return "tense, strained faces — clenched jaw, wide or narrowed eyes, no smiles";
  if (tension >= 4) return "serious, focused faces — firm mouth, steady gaze, no smiles";
  return "calm, relaxed faces matching the quiet mood";
}

export function pickShot(tension = 5, orderIndex = 0): string {
  const list = tension >= 7 ? SHOTS.high : tension >= 4 ? SHOTS.mid : SHOTS.low;
  return list[Math.abs(orderIndex) % list.length];
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export const NO_TEXT =
  "No text anywhere in the image: no letters, numbers, percentages, captions, speech bubbles, logos or watermarks. Screens, displays, gauges and signs show only abstract shapes, glow or blank panels — never readable characters or digits.";

/** 수치·퍼센트는 이미지 모델이 화면 글자로 그려 버리므로 이미지 프롬프트에서만 뺀다 (§10.3) */
export function stripNumbers(s: string): string {
  return s
    .replace(/[+-]?\d[\d.,]*\s*(%|퍼센트|percent)?/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.)])/g, "$1")
    .trim();
}

/** 화풍 + 씬 + 인물 외형 → 이미지 프롬프트. 원고 본문은 넣지 않는다 (§10.3) */
export function buildImagePrompt(i: ImagePromptInput): string {
  if (i.scene.imageMode === "scenery") return buildSceneryPrompt(i);
  const small = i.scene.imageMode === "small";
  const byId = new Map(i.characters.map((c) => [c.id, c]));
  const ids = [...new Set([...(i.scene.povCharacterId ? [i.scene.povCharacterId] : []), ...i.scene.characterIds])].filter((id) => byId.has(id));
  const cast = ids.map((id) => {
    const c = byId.get(id)!;
    const look = c.appearance.trim() || clip(c.description.trim(), 200) || "(no description)";
    const ref = i.refs?.[id];
    const keep = ref ? ` — SAME PERSON as in reference image ref-${ref}.png: keep face, eyes, hair color and hairstyle, body build exactly; do NOT copy the reference's camera angle, pose, facial expression or outfit — those follow this scene` : "";
    return `- ${c.name}${id === i.scene.povCharacterId ? " (point-of-view character)" : ""}: ${look}${keep}`;
  });
  const lines: string[] = [
    `Style: ${i.style.trim()}`,
    `Aspect ratio: ${i.aspect}. Single still frame.`,
    "",
    `Chapter: ${clip(i.chapterTitle.trim(), 100)}`,
    `Scene: ${clip(i.scene.title.trim(), 100)}`,
  ];
  const summary = stripNumbers(i.scene.summary);
  const setting = stripNumbers(i.scene.setting);
  if (summary) lines.push(`What happens: ${clip(summary, 600)}`);
  // 심리 → 표정·몸짓. 안쪽 감정은 눈에 보이는 단서로 바꿔 그리게 한다. 서사(사건 연결·복선)는 넣지 않는다
  // 표정: 직접 지정 > 심리 > 긴장도 기본값. 참조 이미지의 표정(미소 등)이 새어 들지 않게 바로 옆에 다시 적는다
  const expr = i.scene.expression?.trim();
  const psy = i.scene.psychology?.trim();
  const exprLine = expr
    ? `Facial expressions (REQUIRED, the most important part — draw exactly this): ${clip(expr, 300)}`
    : psy
      ? `Facial expressions and body language (the most important part — make them clearly readable; turn inner feelings into concrete visible cues such as a clenched jaw, narrowed or distant eyes, furrowed brows, tense shoulders, gripping hands): ${clip(psy, 400)}`
      : `Facial expressions: ${defaultExpression(i.scene.tension)}`;
  lines.push(exprLine);
  if (expr && psy) lines.push(`Inner feelings behind it: ${clip(psy, 300)}`);
  if (i.refs && Object.keys(i.refs).length)
    lines.push("Reference images are ONLY for identity (face shape, hair, build). Ignore any smile or expression in them; if this scene is dark, tense or sad, the characters must NOT smile.");
  if (setting) lines.push(`Setting and atmosphere: ${clip(setting, 500)}`);
  if (small)
    lines.push(
      `Camera: ${SCENERY_SHOTS[Math.abs(i.scene.orderIndex ?? 0) % SCENERY_SHOTS.length]}. The environment dominates the frame; the characters are small figures seen from a distance, from behind or in silhouette. Convey emotion through posture and the atmosphere.`,
    );
  else lines.push(`Camera: ${pickShot(i.scene.tension, i.scene.orderIndex)}. Show emotion through expression and pose, not a neutral front-facing portrait.`);
  lines.push(cast.length ? `Characters in frame (keep their look exactly):\n${cast.join("\n")}` : "No specific named characters.");
  lines.push("", NO_TEXT);
  return clip(lines.join("\n"), PROMPT_MAX);
}

/** 배경만·인물 작게 모드의 구도 */
export const SCENERY_SHOTS = ["Wide establishing shot", "High-angle wide shot looking down on the place", "Low-angle wide shot toward the sky or ceiling"] as const;

export const NO_PEOPLE = "No people, no human or humanoid figures, no faces, no silhouettes of people — an empty place. Objects, machines and traces of people (belongings, lights left on) are fine.";

/** 배경만: 인물·참조·표정 없이 장소와 분위기만 (§10.3) */
function buildSceneryPrompt(i: ImagePromptInput): string {
  const summary = stripNumbers(i.scene.summary);
  const setting = stripNumbers(i.scene.setting);
  const lines: string[] = [`Style: ${i.style.trim()}`, `Aspect ratio: ${i.aspect}. Single still frame.`, "", `Chapter: ${clip(i.chapterTitle.trim(), 100)}`, `Scene: ${clip(i.scene.title.trim(), 100)}`];
  if (setting) lines.push(`Place and atmosphere (the subject of the image): ${clip(setting, 600)}`);
  if (summary) lines.push(`Context — show only the place where this happens, not the people: ${clip(summary, 400)}`);
  if (i.scene.psychology?.trim()) lines.push(`Mood to express through light, weather, color and composition: ${clip(i.scene.psychology.trim(), 300)}`);
  lines.push(`Camera: ${SCENERY_SHOTS[Math.abs(i.scene.orderIndex ?? 0) % SCENERY_SHOTS.length]}.`);
  lines.push(NO_PEOPLE, "", NO_TEXT);
  return clip(lines.join("\n"), PROMPT_MAX);
}

/** 같은 씬 동시 생성 막기 (§10.4) */
const busy = new Set<string>();

export async function generateSceneImage(sceneId: string, signal?: AbortSignal): Promise<MediaAsset> {
  const scene = getScene(sceneId);
  if (!scene) throw notFound("씬");
  const chapter = getChapter(scene.chapterId);
  if (!chapter) throw notFound("장");
  if (busy.has(sceneId)) throw conflictError("이 씬의 이미지를 이미 만들고 있습니다");
  busy.add(sceneId);
  try {
    const settings = getSettings();
    const characters = listCharacters(scene.projectId);
    // 대표 이미지 파일이 실제로 있는 인물만 첨부한다
    const references: string[] = [];
    const refs: Record<string, number> = {};
    for (const r of scene.imageMode === "scenery" ? [] : pickReferences(scene, characters)) {
      const file = assetFilePath(r.assetId);
      if (file && fs.existsSync(/*turbopackIgnore: true*/ file)) refs[r.characterId] = references.push(file);
    }
    const prompt = buildImagePrompt({ style: settings.image.style, aspect: IMAGE_ASPECT, chapterTitle: chapter.title, scene, characters, refs });
    const provider = getImageProvider(settings.image.provider);
    const model = provider.id === "mock" ? "" : settings.image.model;
    const r = await provider.generateImage({ prompt, aspect: IMAGE_ASPECT, model: model || undefined, references, timeoutMs: settings.image.timeoutSec * 1000, signal });
    // 생성 중 씬이 지워졌으면 저장하지 않는다
    if (!getScene(sceneId)) throw notFound("씬");
    pruneProjectMedia(scene.projectId);
    const asset = addSceneImage({
      projectId: scene.projectId,
      chapterId: scene.chapterId,
      sceneId,
      bytes: r.bytes,
      width: r.width,
      height: r.height,
      provider: provider.id,
      model: r.model,
      prompt,
      promptHash: crypto.createHash("sha256").update(`${provider.id}\n${r.model}\n${prompt}`).digest("hex"),
    });
    trimSceneImages(sceneId, MAX_CANDIDATES);
    return asset;
  } finally {
    busy.delete(sceneId);
  }
}

// ───────── 인물 초상 (§10.6a) ─────────

export function buildPortraitPrompt(style: string, c: Pick<Character, "name" | "appearance" | "description">): string {
  const look = c.appearance.trim() || clip(c.description.trim(), 300) || "(no description)";
  return clip(
    [
      `Style: ${style.trim()}`,
      "Aspect ratio: 1:1. Character reference portrait: one person only, full body, standing, front three-quarter view, neutral expression, plain light-grey background.",
      `Character: ${c.name}`,
      `Appearance: ${look}`,
      "This image will be used as the reference for the same character in many scenes, so draw the face, hair and body clearly.",
      "No text, letters, captions, logos or watermarks.",
    ].join("\n"),
    PROMPT_MAX,
  );
}

export async function generateCharacterPortrait(characterId: string, signal?: AbortSignal): Promise<MediaAsset> {
  const c = getCharacter(characterId);
  if (!c) throw notFound("인물");
  const key = `char:${characterId}`;
  if (busy.has(key)) throw conflictError("이 인물의 초상을 이미 만들고 있습니다");
  busy.add(key);
  try {
    const settings = getSettings();
    // 외형이 비어 있으면 이름·역할·설명으로 먼저 외형을 쓰고 저장한다 (§10.6b)
    if (!c.appearance.trim()) c.appearance = (await generateAppearance(characterId, signal)).appearance;
    const prompt = buildPortraitPrompt(settings.image.style, c);
    const provider = getImageProvider(settings.image.provider);
    const model = provider.id === "mock" ? "" : settings.image.model;
    const r = await provider.generateImage({ prompt, aspect: "1:1", model: model || undefined, timeoutMs: settings.image.timeoutSec * 1000, signal });
    if (!getCharacter(characterId)) throw notFound("인물");
    pruneProjectMedia(c.projectId);
    const asset = addSceneImage({
      projectId: c.projectId,
      chapterId: null,
      sceneId: null,
      characterId,
      bytes: r.bytes,
      width: r.width,
      height: r.height,
      provider: provider.id,
      model: r.model,
      prompt,
      promptHash: crypto.createHash("sha256").update(`${provider.id}\n${r.model}\n${prompt}`).digest("hex"),
    });
    // 대표가 없거나 대표 파일이 사라졌으면 새 초상을 대표로
    if (!c.refAssetId || !getAsset(c.refAssetId)) setCharacterRef(characterId, asset.id);
    return asset;
  } finally {
    busy.delete(key);
  }
}

export function setCharacterReference(characterId: string, assetId: string | null) {
  if (!getCharacter(characterId)) throw notFound("인물");
  if (!setCharacterRef(characterId, assetId)) throw badRequest("이 인물의 초상이나 이 인물이 나오는 씬의 이미지만 대표로 지정할 수 있습니다");
  return getCharacter(characterId)!;
}

// ───────── 인물 외형 자동 작성 (§10.6b) ─────────

const MAX_APPEARANCE = 600;

/** 이름·역할·목표·설명 → 영문 외형 시트. 인물에 저장하고 갱신된 인물을 돌려준다 */
export async function generateAppearance(characterId: string, signal?: AbortSignal): Promise<Character> {
  const c = getCharacter(characterId);
  if (!c) throw notFound("인물");
  const project = getProject(c.projectId);
  if (!project) throw notFound("프로젝트");
  const key = `look:${characterId}`;
  if (busy.has(key)) throw conflictError("이 인물의 외형을 이미 쓰고 있습니다");
  busy.add(key);
  try {
    const others = listCharacters(c.projectId)
      .filter((o) => o.id !== c.id)
      .slice(0, 12)
      .map((o) => `- ${o.name} (${ROLE_LABEL[o.role]}): ${o.appearance.trim() ? clip(o.appearance.trim(), 160) : clip(o.description.trim(), 100) || "-"}`)
      .join("\n");
    const p = appearancePrompt({ meta: project, name: c.name, role: ROLE_LABEL[c.role], aliases: c.aliases, goal: c.goal, flaw: c.flaw, arc: c.arc, description: clip(c.description.trim(), 1200), others });
    const r = await callStructured({ project, runId: uid(), kind: "appearance", step: "appearance", ...p, useCache: false, signal });
    if (!getCharacter(characterId)) throw notFound("인물");
    return updateCharacter(characterId, { appearance: r.data.appearance.trim().slice(0, MAX_APPEARANCE) })!;
  } finally {
    busy.delete(key);
  }
}
