/** 일관성 점검 (F13) — 규칙 기반, 순수 함수. 서버·클라이언트 공용. */
import type { Chapter, Character, ConsistencyIssue, Relationship, Structure } from "./types";

const MAJOR = new Set(["protagonist", "ally", "antagonist", "mentor"]);

export function appearsIn(ch: Chapter, characterId: string) {
  return ch.characterIds.includes(characterId) || ch.povCharacterId === characterId;
}

export function checkConsistency(input: { characters: Character[]; relationships: Relationship[]; chapters: Chapter[]; structure: Structure | null }): ConsistencyIssue[] {
  const { characters, relationships, chapters, structure } = input;
  const issues: ConsistencyIssue[] = [];
  const n = chapters.length;
  if (n === 0) return issues;
  const nameOf = new Map(characters.map((c) => [c.id, c.name]));

  for (const c of characters) {
    const idx = chapters.map((ch, i) => (appearsIn(ch, c.id) ? i : -1)).filter((i) => i >= 0);
    if (idx.length === 0) {
      issues.push({ code: "CHARACTER_UNUSED", severity: "info", message: `${c.name}이(가) 어떤 장에도 등장하지 않습니다.`, characterIds: [c.id] });
      continue;
    }
    const last = idx[idx.length - 1];
    const remaining = n - 1 - last;
    if (MAJOR.has(c.role) && remaining >= Math.ceil(n * 0.3)) {
      issues.push({
        code: "CHARACTER_DROPPED",
        severity: "warn",
        message: `${c.name}이(가) ${last + 1}장 이후 한 번도 등장하지 않습니다.`,
        characterIds: [c.id],
        chapterIds: chapters.slice(last + 1).map((ch) => ch.id),
      });
    }
  }

  for (const r of relationships) {
    const a = nameOf.get(r.sourceId) ?? "?";
    const b = nameOf.get(r.targetId) ?? "?";
    if ((r.validFrom != null && r.validTo != null && r.validFrom > r.validTo) || (r.validFrom != null && (r.validFrom < 1 || r.validFrom > n)) || (r.validTo != null && (r.validTo < 1 || r.validTo > n))) {
      issues.push({ code: "RELATION_RANGE_INVALID", severity: "warn", message: `${a}–${b} 관계의 유효 구간(${r.validFrom ?? "처음"}~${r.validTo ?? "끝"})이 장 범위(1~${n})를 벗어납니다.`, characterIds: [r.sourceId, r.targetId] });
    }
    if (r.hidden && r.validFrom != null && r.validFrom > 1) {
      const before = chapters.slice(0, r.validFrom - 1);
      const together = before.some((ch) => appearsIn(ch, r.sourceId) && appearsIn(ch, r.targetId));
      if (!together) {
        issues.push({
          code: "HIDDEN_NO_FORESHADOW",
          severity: "warn",
          message: `${a}–${b}의 숨겨진 관계가 ${r.validFrom}장에 드러나기 전에 두 인물이 함께 나오는 복선 장이 없습니다.`,
          characterIds: [r.sourceId, r.targetId],
          chapterIds: before.map((ch) => ch.id),
        });
      }
    }
  }

  const actCount = Math.max(structure?.acts.length ?? 0, ...chapters.map((c) => c.actIndex + 1));
  let maxT = -1;
  let maxCh: Chapter | null = null;
  for (const ch of chapters) if (ch.tension > maxT) [maxT, maxCh] = [ch.tension, ch];
  if (maxCh && actCount > 1 && maxCh.actIndex !== actCount - 1) {
    const i = chapters.indexOf(maxCh);
    issues.push({ code: "CLIMAX_NOT_LAST_ACT", severity: "info", message: `긴장도 최고점(${i + 1}장, ${maxT})이 마지막 막에 있지 않습니다.`, chapterIds: [maxCh.id] });
  }
  for (let a = 0; a < actCount; a++) {
    if (!chapters.some((c) => c.actIndex === a)) {
      issues.push({ code: "EMPTY_ACT", severity: "warn", message: `${structure?.acts[a]?.name ?? `${a + 1}막`}에 장이 없습니다.` });
    }
  }
  return issues;
}
