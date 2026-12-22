/**
 * 웹 공개용 변환 (docs/05 §7-1). ProjectBundle → PublishedSnapshot + 포함할 이미지 목록.
 * 공개 허용 필드만 골라 담는다(화이트리스트). 장 본문은 채택된 현재 원고만 text 로 넣고,
 * rawText(원작 원문)·evidence·prompt·작업 기록은 절대 넣지 않는다.
 */
import type { ProjectBundle } from "./types";
import { normalizeSceneBreaks } from "./scene-break";
import { ROLE_LABEL } from "./labels";
import { PublishedSnapshot, type PublishedSnapshotT } from "./schemas";

export interface PublishImage {
  /** 번들 안 경로, 예: images/{assetId}.png */
  path: string;
  assetId: string;
}

const cut = (s: string | null | undefined, max: number) => (s ?? "").trim().slice(0, max);

export function toPublishedSnapshot(
  b: ProjectBundle,
  exportedAt = new Date().toISOString(),
  /** 장 id → 현재 원고 본문 */
  texts: Record<string, string> = {},
): { snapshot: PublishedSnapshotT; images: PublishImage[] } {
  const images = new Map<string, PublishImage>();
  const img = (assetId: string | null | undefined) => {
    if (!assetId) return null;
    const p = `images/${assetId.replace(/[^\w-]/g, "")}.png`;
    images.set(assetId, { path: p, assetId });
    return p;
  };

  const chapters = [...b.chapters].sort((x, y) => x.actIndex - y.actIndex || x.orderIndex - y.orderIndex).slice(0, 200);
  const snapshot: PublishedSnapshotT = {
    format: "sbpub",
    schemaVersion: 1,
    exportedAt,
    work: {
      title: cut(b.project.title, 200) || "제목 없음",
      logline: cut(b.project.logline, 1000),
      synopsis: cut(b.story?.synopsis, 20000),
      genre: cut(b.project.genre, 50),
      lengthLabel: cut(b.project.targetLength, 50),
      mood: cut(b.project.tone, 100),
      tags: [],
    },
    chapters: chapters.map((c, i) => ({
      no: i + 1,
      title: cut(c.title, 200),
      summary: cut(c.summary, 4000),
      ...(texts[c.id]?.trim() ? { text: cut(normalizeSceneBreaks(texts[c.id]), 200000) } : {}),
      scenes: b.scenes
        .filter((s) => s.chapterId === c.id)
        .sort((x, y) => x.orderIndex - y.orderIndex)
        .slice(0, 60)
        .map((s, j) => ({ no: j + 1, title: cut(s.title, 200), summary: cut(s.summary, 2000), image: img(b.sceneImages[s.id]) })),
    })),
    characters: b.characters.slice(0, 80).map((c) => ({
      name: cut(c.name, 100),
      role: ROLE_LABEL[c.role] ?? "",
      description: cut(c.description, 1000),
      image: img(c.refAssetId),
    })),
  };
  return { snapshot: PublishedSnapshot.parse(snapshot), images: [...images.values()] };
}
