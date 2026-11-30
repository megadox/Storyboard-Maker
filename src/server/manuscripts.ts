/**
 * 원고 서비스 (docs/02 §6): 컨텍스트 로드, 상태(갱신 필요) 계산, 작가 편집 저장, 현재 버전 지정.
 * SQL 은 repo/* 에, 컨텍스트 조립 규칙은 pipeline/write-context.ts 에 있다.
 */
import { HttpError, notFound } from "./http";
import { getLatestStory, getProject } from "./repo/projects";
import { getStructure, listChapters, listCharacters, listEvents, listRelationships, createSuggestion, getChapter } from "./repo/entities";
import {
  countChars,
  createManuscript,
  getCurrentManuscript,
  getManuscript,
  getStyle,
  latestVersion,
  listChapterVersions,
  setCurrentManuscript,
  updateManuscriptBody,
} from "./repo/manuscripts";
import { buildWriteContext, staleReasons, type WriteContext } from "./pipeline/write-context";
import { activeRun } from "./pipeline/events";
import type { Act, Chapter, ChapterManuscriptState, Manuscript, ManuscriptOverview, Project, Scene, StyleSettings } from "@/lib/types";
import { listProjectScenes } from "./repo/scenes";

export const conflict = (msg: string) => new HttpError(409, "CONFLICT", msg);

/** 작가 연속 편집을 한 버전으로 합치는 시간 (docs/02 §6.1) */
export const EDIT_MERGE_MS = 5 * 60_000;

export interface ProjectWriteData {
  project: Project;
  style: StyleSettings;
  acts: Act[];
  chapters: Chapter[];
  characters: ReturnType<typeof listCharacters>;
  relationships: ReturnType<typeof listRelationships>;
  events: ReturnType<typeof listEvents>;
  sourceSample: string;
  scenes: Scene[];
}

export function loadProjectWriteData(projectId: string): ProjectWriteData {
  const project = getProject(projectId);
  if (!project) throw notFound("프로젝트");
  const chapters = listChapters(projectId);
  const structure = project.selectedStructureId ? getStructure(project.selectedStructureId) : null;
  const nActs = Math.max(structure?.acts.length ?? 0, ...chapters.map((c) => c.actIndex + 1), 1);
  const acts = Array.from({ length: nActs }, (_, i) => structure?.acts[i] ?? { index: i, name: `${i + 1}막`, ratio: 0 });
  const style = getStyle(projectId);
  const story = style.useSourceAsSample ? getLatestStory(projectId) : null;
  return {
    project,
    style,
    acts,
    chapters,
    characters: listCharacters(projectId),
    relationships: listRelationships(projectId),
    events: listEvents(projectId),
    sourceSample: story?.rawText ?? "",
    scenes: listProjectScenes(projectId),
  };
}

/** 장 하나의 집필 컨텍스트. prev 는 앞 장의 현재 원고 */
export function contextFor(data: ProjectWriteData, chapterId: string): WriteContext {
  const idx = data.chapters.findIndex((c) => c.id === chapterId);
  const prevCh = idx > 0 ? data.chapters[idx - 1] : null;
  const prevMs = prevCh ? getCurrentManuscript(prevCh.id) : null;
  return buildWriteContext({
    ...data,
    chapterId,
    prev: prevMs ? { body: prevMs.body, summary: prevMs.summary, endState: prevMs.endState } : null,
  });
}

export function manuscriptOverview(projectId: string): ManuscriptOverview {
  const data = loadProjectWriteData(projectId);
  const chapters: ChapterManuscriptState[] = data.chapters.map((ch, i) => {
    const versions = listChapterVersions(ch.id);
    const current = versions.find((v) => v.id === ch.currentManuscriptId) ?? null;
    const newest = versions[0] ?? null;
    const newer = current && newest && newest.version > current.version && newest.origin === "ai" ? newest.id : null;
    const reasons = current ? staleReasons(current.contextHash, contextFor(data, ch.id).hashParts) : [];
    return {
      chapterId: ch.id,
      chapterNo: i + 1,
      current,
      versionCount: versions.length,
      newerVersionId: newer,
      status: !current ? "empty" : current.origin === "user" ? "edited" : "draft",
      staleReasons: reasons,
      targetChars: data.style.targetCharsPerChapter,
    };
  });
  const written = chapters.filter((c) => c.current);
  return {
    style: data.style,
    chapters,
    totals: {
      written: written.length,
      chapters: chapters.length,
      chars: written.reduce((a, c) => a + (c.current?.charCount ?? 0), 0),
      targetChars: chapters.length * data.style.targetCharsPerChapter,
    },
    activeRunId: activeRun(projectId, "write"),
  };
}

/**
 * 작가 편집 저장 (docs/02 §6.1). baseVersionId 가 현재 버전과 다르면 CONFLICT.
 * 현재가 작가 편집 버전이고 최신이며 5분 안이면 그 버전을 갱신, 아니면 새 버전.
 */
export function saveEdit(chapterId: string, body: string, baseVersionId: string | null, nowMs = Date.now()): Manuscript {
  const ch = getChapter(chapterId);
  if (!ch) throw notFound("장");
  const cur = getCurrentManuscript(chapterId);
  if ((cur?.id ?? null) !== (baseVersionId ?? null)) throw conflict("다른 곳에서 원고가 바뀌었습니다. 새로고침 후 다시 저장하세요.");
  if (cur && cur.body === body) return cur;
  const latest = latestVersion(chapterId);
  if (cur && cur.origin === "user" && cur.kind === "edit" && latest?.id === cur.id && nowMs - Date.parse(cur.updatedAt) < EDIT_MERGE_MS) {
    return updateManuscriptBody(cur.id, body)!;
  }
  let contextHash = cur?.contextHash ?? "";
  if (!cur) contextHash = contextFor(loadProjectWriteData(ch.projectId), chapterId).contextHash;
  return createManuscript(
    { projectId: ch.projectId, chapterId, body, summary: cur?.summary ?? "", endState: cur?.endState ?? "", origin: "user", kind: "edit", contextHash, deviations: [] },
    true,
  );
}

export function makeCurrent(manuscriptId: string) {
  const m = getManuscript(manuscriptId);
  if (!m) throw notFound("원고");
  setCurrentManuscript(m.chapterId, m.id);
  return m;
}

/** deviations → 장 카드 갱신 제안 (F12 흐름으로 채택) */
export function deviationsToSuggestion(manuscriptId: string) {
  const m = getManuscript(manuscriptId);
  if (!m) throw notFound("원고");
  const ch = getChapter(m.chapterId);
  if (!ch) throw notFound("장");
  if (!m.summary.trim()) throw new HttpError(400, "BAD_REQUEST", "원고 요약이 없어 카드에 반영할 내용이 없습니다");
  return createSuggestion(ch.projectId, {
    kind: "chapter_update",
    targetId: ch.id,
    payload: { chapter: { title: ch.title, summary: m.summary, purpose: ch.purpose, beat: ch.beat, tension: ch.tension }, evidence: m.deviations.join(" / ") },
    rationale: `원고 v${m.version}이 카드와 달라졌습니다: ${m.deviations.join("; ") || "요약 갱신"}. 장 요약을 원고 내용으로 바꿉니다.`,
  });
}

export { countChars };
