/**
 * 검증 단계 (A12) — 순수 함수. LLM 결과를 저장 가능한 형태로 정리한다.
 * - 별칭·동명 인물 병합 → key 재매핑
 * - 존재하지 않는 key 참조 제거
 * - 자기 관계·중복 관계 제거
 * - 긴장도 클램프, 막 인덱스 보정, 추천 1개로 정규화, 빈 후보 제거
 */
import type { ExtractOutputT, RelateOutputT, StructureCandidateT } from "@/lib/schemas";

export interface ValidateReport {
  mergedCharacters: number;
  droppedRefs: number;
  droppedRelationships: number;
  droppedCandidates: number;
}

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

export function validateExtract(ex: ExtractOutputT) {
  const report = { mergedCharacters: 0, droppedRefs: 0 };
  const keyMap = new Map<string, string>();
  const byName = new Map<string, ExtractOutputT["characters"][number]>();
  const characters: ExtractOutputT["characters"] = [];
  const seenKeys = new Set<string>();

  for (const c of ex.characters) {
    const names = [c.name, ...c.aliases].map(norm).filter(Boolean);
    const existing = names.map((n) => byName.get(n)).find(Boolean);
    if (existing || seenKeys.has(c.key)) {
      const target = existing ?? characters.find((x) => x.key === c.key)!;
      keyMap.set(c.key, target.key);
      target.aliases = Array.from(new Set([...target.aliases, ...(c.name !== target.name ? [c.name] : []), ...c.aliases])).filter((a) => a !== target.name);
      for (const f of ["goal", "flaw", "arc", "description"] as const) if (!target[f] && c[f]) target[f] = c[f];
      if (target.role === "other" && c.role !== "other") target.role = c.role;
      for (const n of names) byName.set(n, target);
      report.mergedCharacters++;
      continue;
    }
    const copy = { ...c, name: c.name.trim(), aliases: c.aliases.filter((a) => a.trim() && a !== c.name) };
    characters.push(copy);
    seenKeys.add(c.key);
    keyMap.set(c.key, c.key);
    for (const n of names) byName.set(n, copy);
  }

  const resolve = (k: string | null | undefined) => (k ? (keyMap.get(k) ?? null) : null);
  const mapKeys = (keys: string[]) => {
    const out = new Set<string>();
    for (const k of keys) {
      const r = resolve(k);
      if (r) out.add(r);
      else report.droppedRefs++;
    }
    return [...out];
  };
  const events = ex.events.map((e) => ({ ...e, characterKeys: mapKeys(e.characterKeys) }));
  return { extract: { ...ex, characters, events }, resolve, mapKeys, report };
}

export function validateRelationships(rel: RelateOutputT, resolve: (k: string) => string | null) {
  let dropped = 0;
  const out = new Map<string, RelateOutputT["relationships"][number]>();
  for (const r of rel.relationships) {
    const s = resolve(r.sourceKey);
    const t = resolve(r.targetKey);
    if (!s || !t || s === t) {
      dropped++;
      continue;
    }
    let vf = r.validFrom;
    let vt = r.validTo;
    if (vf != null && vf < 1) vf = 1;
    if (vf != null && vt != null && vf > vt) [vf, vt] = [vt, vf];
    const pairKey = [s, t].sort().join("|") + "|" + r.type;
    const prev = out.get(pairKey);
    if (prev) {
      dropped++;
      if (r.strength <= prev.strength) continue;
    }
    out.set(pairKey, { ...r, sourceKey: s, targetKey: t, strength: Math.max(1, Math.min(5, Math.round(r.strength))), validFrom: vf, validTo: vt });
  }
  return { relationships: [...out.values()], dropped };
}

export function validateCandidates(
  cands: StructureCandidateT[],
  mapKeys: (keys: string[]) => string[],
  resolve: (k: string) => string | null,
  eventKeys: Set<string>,
  opts: { requireRecommended: boolean },
) {
  let dropped = 0;
  const seen = new Set<string>();
  const out: StructureCandidateT[] = [];
  for (const c of cands) {
    if (seen.has(c.templateType) || c.chapters.length === 0) {
      dropped++;
      continue;
    }
    seen.add(c.templateType);
    const acts = [...c.acts].sort((a, b) => a.index - b.index).map((a, i) => ({ ...a, index: i }));
    const maxAct = Math.max(0, acts.length - 1);
    const chapters = c.chapters.map((ch) => ({
      ...ch,
      actIndex: Math.max(0, Math.min(maxAct, ch.actIndex)),
      tension: Math.round(Math.max(0, Math.min(10, ch.tension)) * 10) / 10,
      povKey: ch.povKey ? resolve(ch.povKey) : null,
      characterKeys: mapKeys(ch.characterKeys),
      eventKeys: ch.eventKeys.filter((k) => eventKeys.has(k)),
    }));
    // 막 순서대로 정렬(같은 막 안에서는 원래 순서 유지)
    chapters.sort((a, b) => a.actIndex - b.actIndex);
    out.push({ ...c, acts, chapters });
  }
  if (opts.requireRecommended && out.length) {
    const idx = Math.max(0, out.findIndex((c) => c.recommended));
    out.forEach((c, i) => (c.recommended = i === idx));
    out.sort((a, b) => Number(b.recommended) - Number(a.recommended));
  } else out.forEach((c) => (c.recommended = false));
  return { candidates: out, dropped };
}
