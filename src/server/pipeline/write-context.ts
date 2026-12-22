/**
 * 집필 컨텍스트 조립 (A16, docs/02 §6.2). DB 접근 없는 순수 함수 — 단위 테스트 대상.
 * 원문 전체는 넣지 않는다. 결과의 hashParts 는 "갱신 필요" 판정(§6.5)에 쓴다.
 */
import { createHash } from "node:crypto";
import type { Act, Chapter, Character, Project, Relationship, Scene, StaleReason, StoryEvent, StyleSettings } from "@/lib/types";
import { REL_LABEL, ROLE_LABEL } from "@/lib/labels";

export const PREV_TAIL_CHARS = 1500;

export interface PrevManuscript {
  body: string;
  summary: string;
  endState: string;
}

export interface WriteContextInput {
  project: Pick<Project, "title" | "genre" | "targetLength" | "tone" | "logline">;
  style: StyleSettings;
  acts: Act[];
  /** 장 번호 순(act_index, order_index)으로 정렬된 전체 장 */
  chapters: Chapter[];
  characters: Character[];
  relationships: Relationship[];
  events: StoryEvent[];
  chapterId: string;
  /** k-1 장의 현재 원고. 없으면 null */
  prev: PrevManuscript | null;
  /** 문체 예시(원문 앞부분). style.useSourceAsSample 일 때만 */
  sourceSample?: string;
  /** M12: 프로젝트 씬(장 id 로 거른다). 없으면 씬 블록·해시 없음 */
  scenes?: Scene[];
}

export interface RelationLine {
  a: string;
  b: string;
  text: string;
  secret: boolean;
}

export interface WriteContext {
  chapterNo: number;
  chapter: Chapter;
  actName: string;
  pov: { mode: StyleSettings["pov"]; resolved: "first" | "thirdLimited" | "thirdOmniscient"; characterName: string | null };
  meta: string;
  map: string;
  card: string;
  /** 이 장의 씬 수 (본문에 씬 구분선을 넣는 기준) */
  sceneCount: number;
  cast: string;
  relations: RelationLine[];
  events: string;
  prev: { summary: string; endState: string; tail: string } | null;
  prevMissing: boolean;
  prevCardSummary: string | null;
  next: string | null;
  styleSample: string | null;
  hashParts: Record<StaleReason, string>;
  contextHash: string;
}

const h = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** 장 번호(1-based)로 이 장에 유효한 관계인지 (F10 규칙) */
export function isValidAt(r: Pick<Relationship, "validFrom" | "validTo">, k: number) {
  return (r.validFrom == null || r.validFrom <= k) && (r.validTo == null || k <= r.validTo);
}

/** 숨겨진 관계가 k장 시점에 아직 드러나지 않았는지. 드러나는 장을 모르면(null) 계속 숨김으로 본다 */
export function isSecretAt(r: Pick<Relationship, "hidden" | "validFrom">, k: number) {
  return r.hidden && (r.validFrom == null || r.validFrom > k);
}

/** 본문 끝 n자. 앞쪽 잘린 문장은 버리고 문장 경계에서 시작한다 */
export function tailAtSentence(body: string, n = PREV_TAIL_CHARS) {
  const chars = Array.from(body);
  if (chars.length <= n) return body.trim();
  const tail = chars.slice(-n).join("");
  const m = /[.!?。…]["'”’」』)]?\s+|\n/.exec(tail);
  return (m && m.index < 400 ? tail.slice(m.index + m[0].length) : tail).trim();
}

export function tensionGuide(t: number) {
  if (t <= 3) return "느린 호흡. 정서·관계·일상 묘사에 여유를 둔다";
  if (t <= 6) return "보통 호흡. 장면 전환과 대화로 이야기를 앞으로 민다";
  if (t <= 8) return "빠른 전개. 갈등을 고조시키고 장면을 짧게 끊는다";
  return "정점의 긴박감. 짧은 문장, 즉각적인 행동과 결과";
}

export function buildWriteContext(input: WriteContextInput): WriteContext {
  const { project, style, chapters, characters, relationships, events } = input;
  const idx = chapters.findIndex((c) => c.id === input.chapterId);
  if (idx < 0) throw new Error("장을 찾을 수 없습니다");
  const k = idx + 1;
  const chapter = chapters[idx];
  const byId = new Map(characters.map((c) => [c.id, c]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? null) : null);
  const actName = input.acts[chapter.actIndex]?.name ?? `${chapter.actIndex + 1}막`;

  const povName = nameOf(chapter.povCharacterId);
  const resolved = style.pov === "auto" ? (povName ? "thirdLimited" : "thirdOmniscient") : style.pov;

  const meta = [`제목: ${project.title}`, `장르: ${project.genre}`, `분량: ${project.targetLength}`, `톤: ${project.tone}`, project.logline ? `로그라인: ${project.logline}` : ""].filter(Boolean).join("\n");

  const map = chapters.map((c, i) => `${i + 1}장 ${c.title}${c.summary ? ` — ${firstLine(c.summary)}` : ""}${i === idx ? "  ← 지금 쓸 장" : ""}`).join("\n");

  const card = [
    `장 번호: ${k}장 / 전체 ${chapters.length}장`,
    `막: ${actName}`,
    `장 제목: ${chapter.title}`,
    `요약: ${chapter.summary || "(없음)"}`,
    chapter.purpose ? `서사적 역할: ${chapter.purpose}` : "",
    chapter.beat ? `비트: ${chapter.beat}` : "",
    `긴장도: ${chapter.tension}/10 — ${tensionGuide(chapter.tension)}`,
    `시점 인물: ${povName ?? "(지정 없음)"}`,
  ]
    .filter(Boolean)
    .join("\n");

  // 씬 구성 (docs/02 §9.4): 씬이 있을 때만 카드 뒤에 붙이고 카드 해시에 넣는다
  const scenes = (input.scenes ?? []).filter((s) => s.chapterId === chapter.id).sort((a, b) => a.orderIndex - b.orderIndex);
  const sceneBlock = scenes.length
    ? [
        "씬 구성 (이 순서대로 쓰고, 묘사 메모를 본문에 녹인다):",
        ...scenes.map((s, i) =>
          [`${i + 1}. ${s.title}${s.summary ? ` — ${s.summary}` : ""}`, s.psychology ? `   심리: ${s.psychology}` : "", s.setting ? `   주변: ${s.setting}` : "", s.narrative ? `   서사: ${s.narrative}` : ""].filter(Boolean).join("\n"),
        ),
      ].join("\n")
    : "";
  const cardWithScenes = sceneBlock ? `${card}\n\n${sceneBlock}` : card;

  const castIds = [...new Set([...(chapter.povCharacterId ? [chapter.povCharacterId] : []), ...chapter.characterIds])].filter((id) => byId.has(id));
  const castSet = new Set(castIds);
  const cast = castIds
    .map((id) => {
      const c = byId.get(id)!;
      const parts = [
        `- ${c.name}${c.aliases.length ? ` (다른 호칭: ${c.aliases.join(", ")})` : ""} · ${ROLE_LABEL[c.role]}`,
        c.goal ? `  목표: ${c.goal}` : "",
        c.flaw ? `  결핍: ${c.flaw}` : "",
        c.arc ? `  아크: ${c.arc}` : "",
        c.description ? `  설명: ${c.description}` : "",
      ];
      return parts.filter(Boolean).join("\n");
    })
    .join("\n");

  const relations: RelationLine[] = relationships
    .filter((r) => castSet.has(r.sourceId) && castSet.has(r.targetId))
    .filter((r) => isSecretAt(r, k) || isValidAt(r, k))
    .map((r) => {
      const a = nameOf(r.sourceId)!;
      const b = nameOf(r.targetId)!;
      const secret = isSecretAt(r, k);
      const arrow = r.direction === "one" ? "→" : "↔";
      const base = `${a} ${arrow} ${b}: ${r.label || REL_LABEL[r.type]} (${REL_LABEL[r.type]}, 강도 ${r.strength}/5)${r.note ? ` — ${r.note}` : ""}`;
      return { a, b, secret, text: secret ? `${base} [아직 드러나지 않음 — 암시만 허용, 명시 금지]` : base };
    });

  const evs = events
    .filter((e) => e.chapterId === chapter.id)
    .map((e) => `- ${e.title}: ${e.summary}${e.location ? ` (장소: ${e.location})` : ""}`)
    .join("\n");

  const prevChapter = idx > 0 ? chapters[idx - 1] : null;
  const prev = prevChapter && input.prev ? { summary: input.prev.summary, endState: input.prev.endState, tail: tailAtSentence(input.prev.body) } : null;
  const prevMissing = !!prevChapter && !input.prev;
  const prevCardSummary = prevMissing ? prevChapter!.summary || prevChapter!.title : null;

  const nextChapter = chapters[idx + 1] ?? null;
  const next = nextChapter ? `${k + 1}장 ${nextChapter.title}${nextChapter.summary ? ` — ${nextChapter.summary}` : ""}` : null;

  const hashParts: Record<StaleReason, string> = {
    card: h([
      chapter.title,
      chapter.summary,
      chapter.purpose,
      chapter.beat,
      chapter.tension,
      chapter.povCharacterId,
      chapter.characterIds,
      chapter.actIndex,
      k,
      ...(scenes.length ? [scenes.map((s) => [s.title, s.summary, s.psychology, s.setting, s.narrative])] : []),
    ]),
    characters: h(castIds.map((id) => byId.get(id)).map((c) => [c!.name, c!.aliases, c!.role, c!.goal, c!.flaw, c!.arc, c!.description])),
    relations: h(relations.map((r) => r.text)),
    prev: h(prev ? [prev.summary, prev.endState, prev.tail] : [prevCardSummary]),
    style: h(style),
  };
  const contextHash = encodeHash(hashParts);
  const styleSample = style.useSourceAsSample && input.sourceSample ? Array.from(input.sourceSample).slice(0, 1500).join("") : null;

  return { chapterNo: k, chapter, actName, pov: { mode: style.pov, resolved, characterName: povName }, meta, map, card: cardWithScenes, sceneCount: scenes.length, cast, relations, events: evs, prev, prevMissing, prevCardSummary, next, styleSample, hashParts, contextHash };
}

const firstLine = (t: string) => {
  const line = t.split("\n")[0];
  return Array.from(line).length > 80 ? Array.from(line).slice(0, 80).join("") + "…" : line;
};

/** context_hash 형식: "card:xxxx|characters:xxxx|..." — 무엇이 바뀌었는지 알 수 있게 부분별로 둔다 */
export function encodeHash(parts: Record<StaleReason, string>) {
  return (Object.keys(parts) as StaleReason[]).map((k) => `${k}:${parts[k]}`).join("|");
}

export function decodeHash(hash: string): Partial<Record<StaleReason, string>> {
  const out: Partial<Record<StaleReason, string>> = {};
  for (const seg of hash.split("|")) {
    const [k, v] = seg.split(":");
    if (k && v) out[k as StaleReason] = v;
  }
  return out;
}

/** 저장된 해시와 현재 컨텍스트를 비교해 바뀐 부분 목록 */
export function staleReasons(saved: string, current: Record<StaleReason, string>): StaleReason[] {
  if (!saved) return [];
  const old = decodeHash(saved);
  return (Object.keys(current) as StaleReason[]).filter((k) => old[k] !== undefined && old[k] !== current[k]);
}
