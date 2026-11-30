/**
 * 이어 만들기 컨텍스트 조립 (A20, docs/02 §7.2~7.3). DB 접근 없는 순수 함수 — 단위 테스트 대상.
 * 장 확장(expand)과 후속편(sequel)이 이어받을 인물·관계와 프롬프트에 넣을 블록을 만든다.
 */
import type { Act, Chapter, Character, DeriveMode, Project, Relationship, StoryEvent } from "@/lib/types";
import { REL_LABEL, ROLE_LABEL } from "@/lib/labels";
import { isSecretAt, isValidAt, tailAtSentence, tensionGuide } from "./write-context";

export const EXPAND_BODY_MAX = 12000;
export const SEQUEL_TAIL_CHARS = 3000;

export interface DeriveManuscript {
  body: string;
  summary: string;
  endState: string;
}

export interface DeriveContextInput {
  mode: DeriveMode;
  project: Pick<Project, "title" | "genre" | "targetLength" | "tone" | "logline">;
  acts: Act[];
  /** 장 번호 순(act_index, order_index)으로 정렬된 전체 장 */
  chapters: Chapter[];
  characters: Character[];
  relationships: Relationship[];
  events: StoryEvent[];
  /** 장 ID → 현재 원고 */
  manuscripts: Map<string, DeriveManuscript>;
  /** expand 의 대상 장. sequel 은 무시(마지막 장) */
  chapterId?: string | null;
}

export interface CarriedRelationship {
  rel: Relationship;
  /** 기준 장 시점에 아직 드러나지 않았으면 true */
  hidden: boolean;
}

export interface DeriveContext {
  mode: DeriveMode;
  /** 기준 장 번호(1-based) */
  chapterNo: number;
  chapter: Chapter;
  /** 이어받을 인물. key = c1, c2 … */
  carried: { key: string; character: Character }[];
  carriedRelationships: CarriedRelationship[];
  meta: string;
  map: string;
  cast: string;
  relations: string;
  /** expand: 대상 장 블록 / sequel: 마지막 장 블록 */
  focus: string;
  /** 기준 장(sequel) 또는 대상 장(expand)의 원고가 없어 카드 요약으로 대신했는지 */
  manuscriptMissing: boolean;
}

const chars = (t: string) => Array.from(t);
const clip = (t: string, n: number) => (chars(t).length > n ? chars(t).slice(0, n).join("") + "\n…(이하 생략)" : t);

export function buildDeriveContext(input: DeriveContextInput): DeriveContext {
  const { mode, project, chapters, characters, relationships, events, manuscripts } = input;
  if (!chapters.length) throw new Error("장이 없습니다");
  const idx = mode === "sequel" ? chapters.length - 1 : chapters.findIndex((c) => c.id === input.chapterId);
  if (idx < 0) throw new Error("장을 찾을 수 없습니다");
  const k = idx + 1;
  const chapter = chapters[idx];
  const byId = new Map(characters.map((c) => [c.id, c]));
  const nameOf = (id: string | null) => (id ? (byId.get(id)?.name ?? null) : null);

  // 이어받을 인물 (§7.2)
  const castIds = [...new Set([...(chapter.povCharacterId ? [chapter.povCharacterId] : []), ...chapter.characterIds])].filter((id) => byId.has(id));
  const carriedChars = mode === "sequel" || castIds.length === 0 ? characters : castIds.map((id) => byId.get(id)!);
  const carried = carriedChars.map((c, i) => ({ key: `c${i + 1}`, character: c }));
  const carriedSet = new Set(carriedChars.map((c) => c.id));
  const carriedRelationships: CarriedRelationship[] = relationships
    .filter((r) => carriedSet.has(r.sourceId) && carriedSet.has(r.targetId))
    .filter((r) => isValidAt(r, k) || isSecretAt(r, k))
    .map((r) => ({ rel: r, hidden: isSecretAt(r, k) }));

  const meta = [`제목: ${project.title}`, `장르: ${project.genre}`, `분량: ${project.targetLength}`, `톤: ${project.tone}`, project.logline ? `로그라인: ${project.logline}` : ""].filter(Boolean).join("\n");

  const map = chapters
    .map((c, i) => {
      const ms = manuscripts.get(c.id);
      const sum = ms?.summary || c.summary;
      return `${i + 1}장 ${c.title}${sum ? ` — ${sum.replace(/\s*\n\s*/g, " ")}` : ""}${i === idx ? (mode === "expand" ? "  ← 확장할 장" : "  ← 마지막 장") : ""}`;
    })
    .join("\n");

  const keyOf = new Map(carried.map((c) => [c.character.id, c.key]));
  const cast = carried
    .map(({ key, character: c }) =>
      [
        `- ${key}: ${c.name}${c.aliases.length ? ` (다른 호칭: ${c.aliases.join(", ")})` : ""} · ${ROLE_LABEL[c.role]}`,
        c.goal ? `  목표: ${c.goal}` : "",
        c.flaw ? `  결핍: ${c.flaw}` : "",
        c.arc ? `  아크: ${c.arc}` : "",
        c.description ? `  설명: ${c.description}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n");

  const relations = carriedRelationships
    .map(({ rel: r, hidden }) => {
      const arrow = r.direction === "one" ? "→" : "↔";
      const base = `- ${nameOf(r.sourceId)}(${keyOf.get(r.sourceId)}) ${arrow} ${nameOf(r.targetId)}(${keyOf.get(r.targetId)}): ${r.label || REL_LABEL[r.type]} (${REL_LABEL[r.type]}, 강도 ${r.strength}/5)${r.note ? ` — ${r.note}` : ""}`;
      return hidden ? `${base} [${k}장 시점까지 아직 드러나지 않음]` : base;
    })
    .join("\n");

  const actName = input.acts[chapter.actIndex]?.name ?? `${chapter.actIndex + 1}막`;
  const card = [
    `장 번호: ${k}장 / 전체 ${chapters.length}장`,
    `막: ${actName}`,
    `장 제목: ${chapter.title}`,
    `요약: ${chapter.summary || "(없음)"}`,
    chapter.purpose ? `서사적 역할: ${chapter.purpose}` : "",
    chapter.beat ? `비트: ${chapter.beat}` : "",
    `긴장도: ${chapter.tension}/10 — ${tensionGuide(chapter.tension)}`,
    `시점 인물: ${nameOf(chapter.povCharacterId) ?? "(지정 없음)"}`,
    castIds.length ? `등장 인물: ${castIds.map(nameOf).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const ms = manuscripts.get(chapter.id) ?? null;
  let focus: string;
  if (mode === "expand") {
    const evs = events.filter((e) => e.chapterId === chapter.id).map((e) => `- ${e.title}: ${e.summary}${e.location ? ` (장소: ${e.location})` : ""}`);
    const prevCh = idx > 0 ? chapters[idx - 1] : null;
    const prevMs = prevCh ? manuscripts.get(prevCh.id) : undefined;
    const nextCh = chapters[idx + 1] ?? null;
    focus = [
      "## 확장할 장 카드",
      card,
      "",
      "## 이 장에 배정된 사건",
      evs.length ? evs.join("\n") : "(없음 — 카드 요약을 따름)",
      "",
      "## 앞 장 (새 작품의 출발점)",
      prevCh ? (prevMs ? `${k - 1}장 ${prevCh.title} 요약: ${prevMs.summary}\n끝 상태: ${prevMs.endState}` : `${k - 1}장 ${prevCh.title} 카드 요약: ${prevCh.summary || "(없음)"}`) : "(원작의 첫 장입니다. 이야기 세계의 시작부터 다룹니다.)",
      "",
      "## 다음 장 (새 작품이 넘지 말아야 할 경계)",
      nextCh ? `${k + 1}장 ${nextCh.title}: ${nextCh.summary || "(없음)"}` : "(원작의 마지막 장입니다.)",
      "",
      "## 이 장의 현재 원고",
      ms ? `<원고>\n${clip(ms.body, EXPAND_BODY_MAX)}\n</원고>` : "(아직 원고가 없습니다 — 카드와 사건을 바탕으로 확장합니다.)",
    ].join("\n");
  } else {
    focus = [
      "## 원작 마지막 장 카드",
      card,
      "",
      "## 원작의 결말 (새 작품의 출발점)",
      ms
        ? [`마지막 장 요약: ${ms.summary}`, `끝 상태: ${ms.endState}`, "마지막 부분:", `<원작끝>\n${tailAtSentence(ms.body, SEQUEL_TAIL_CHARS)}\n</원작끝>`].join("\n")
        : `마지막 장 원고가 아직 없습니다. 카드 요약: ${chapter.summary || chapter.title}`,
    ].join("\n");
  }

  return { mode, chapterNo: k, chapter, carried, carriedRelationships, meta, map, cast, relations, focus, manuscriptMissing: !ms };
}
