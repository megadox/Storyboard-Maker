/** 웹 공개용 번들(.sbpub.zip) 생성 (docs/05 §7-2) */
import fs from "node:fs";
import { toPublishedSnapshot } from "@/lib/publish";
import type { ProjectBundle } from "@/lib/types";
import { assetFilePath } from "../repo/media";
import { getCurrentManuscript } from "../repo/manuscripts";
import { makeZip, type ZipEntry } from "./zip";

export function buildWebBundle(b: ProjectBundle): { zip: Buffer; missing: number } {
  const texts: Record<string, string> = {};
  for (const c of b.chapters) {
    const m = c.currentManuscriptId ? getCurrentManuscript(c.id) : null;
    if (m?.body) texts[c.id] = m.body;
  }
  const { snapshot, images } = toPublishedSnapshot(b, undefined, texts);
  const entries: ZipEntry[] = [];
  const missingPaths = new Set<string>();
  for (const im of images) {
    const file = assetFilePath(im.assetId);
    if (file && fs.existsSync(/*turbopackIgnore: true*/ file)) entries.push({ name: im.path, data: fs.readFileSync(/*turbopackIgnore: true*/ file) });
    else missingPaths.add(im.path);
  }
  // 파일이 없는 이미지는 참조를 지운다 (사이트가 번들에 없는 이미지를 거부하므로)
  const drop = <T extends { image: string | null }>(x: T): T => (x.image && missingPaths.has(x.image) ? { ...x, image: null } : x);
  const clean = {
    ...snapshot,
    chapters: snapshot.chapters.map((c) => ({ ...c, scenes: c.scenes.map(drop) })),
    characters: snapshot.characters.map(drop),
  };
  entries.unshift({ name: "snapshot.json", data: Buffer.from(JSON.stringify(clean, null, 2), "utf8") });
  return { zip: makeZip(entries), missing: missingPaths.size };
}
