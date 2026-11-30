/**
 * 분석 파이프라인 (docs/02 §3): preprocess → extract → relate → structure → validate → render.
 * LLM 결과는 validate 단계에서 한 트랜잭션으로 저장한다.
 */
import { callStructured } from "../ai/call";
import { extractPrompt, relatePrompt, structurePrompt, summarizePrompt, type StoryMeta } from "../ai/prompts";
import { AiError } from "../ai/types";
import { transaction, uid } from "../db";
import { addStory, getLatestStory, getProject, setSynopsis, updateProject } from "../repo/projects";
import { clearAiData, createCharacter, createEvent, createRelationship, createStructure, listCharacters, listEvents, listRelationships, listStructures } from "../repo/entities";
import type { ExtractOutputT, RelateOutputT, StructureCandidateT } from "@/lib/schemas";
import type { Project, TemplateType } from "@/lib/types";
import { splitChunks } from "./chunk";
import { emit, openRun } from "./events";
import { validateCandidates, validateExtract, validateRelationships } from "./validate";
import { TEMPLATE_LABEL } from "@/lib/labels";

export const MAX_STORY_LEN = 200_000;

const metaOf = (p: Project): StoryMeta => ({ title: p.title, genre: p.genre, targetLength: p.targetLength, tone: p.tone });

function step(runId: string, name: string, status: "running" | "done" | "cached" | "failed", extra: { detail?: string; counts?: Record<string, number> } = {}) {
  emit(runId, { type: "step", data: { step: name, status, ...extra } });
}

/** 분석을 시작하고 runId 를 즉시 돌려준다. 실행은 백그라운드. */
export function startAnalysis(projectId: string): string {
  const runId = uid();
  openRun(runId, projectId);
  void runAnalysis(projectId, runId).catch(() => {
    /* 오류는 이벤트로 전달됨 */
  });
  return runId;
}

export async function runAnalysis(projectId: string, runId: string) {
  let current = "preprocess";
  try {
    const project = getProject(projectId);
    const story = getLatestStory(projectId);
    if (!project || !story) throw new AiError("INTERNAL", "프로젝트 또는 스토리가 없습니다");
    const meta = metaOf(project);
    const base = { project, runId, kind: "analyze" as const };

    // 1. preprocess
    step(runId, "preprocess", "running");
    const chunks = splitChunks(story.rawText);
    let text = story.rawText;
    if (chunks.length > 1) {
      const summaries: string[] = [];
      for (let i = 0; i < chunks.length; i++) {
        step(runId, "preprocess", "running", { detail: `청크 요약 ${i + 1}/${chunks.length}` });
        const p = summarizePrompt(chunks[i], i, chunks.length);
        const r = await callStructured({ ...base, step: "summarize", ...p });
        summaries.push(r.data.summary);
      }
      text = summaries.join("\n\n");
    }
    setSynopsis(story.id, chunks.length > 1 ? text : "");
    step(runId, "preprocess", "done", { counts: { chunks: chunks.length } });

    // 2. extract
    current = "extract";
    step(runId, "extract", "running");
    const ex = await callStructured({ ...base, step: "extract", ...extractPrompt(meta, text) });
    const v = validateExtract(ex.data);
    step(runId, "extract", ex.cached ? "cached" : "done", { counts: { characters: v.extract.characters.length, events: v.extract.events.length } });
    emit(runId, { type: "partial", data: { projectId, characters: v.extract.characters.map((c) => ({ name: c.name, role: c.role })) } });

    // 3. relate
    current = "relate";
    step(runId, "relate", "running");
    const charBrief = v.extract.characters.map((c) => ({ key: c.key, name: c.name, role: c.role }));
    const rel = await callStructured({ ...base, step: "relate", ...relatePrompt(meta, text, charBrief) });
    const vr = validateRelationships(rel.data, (k) => v.resolve(k));
    step(runId, "relate", rel.cached ? "cached" : "done", { counts: { relationships: vr.relationships.length } });

    // 4. structure
    current = "structure";
    step(runId, "structure", "running");
    const evBrief = v.extract.events.map((e) => ({ key: e.key, title: e.title, summary: e.summary }));
    const st = await callStructured({ ...base, step: "structure", ...structurePrompt(meta, text, charBrief, evBrief, null) });
    const vc = validateCandidates(st.data.candidates, v.mapKeys, (k) => v.resolve(k), new Set(v.extract.events.map((e) => e.key)), { requireRecommended: true });
    if (vc.candidates.length === 0) throw new AiError("AI_OUTPUT_INVALID", "유효한 구조안이 없습니다");
    step(runId, "structure", st.cached ? "cached" : "done", { counts: { candidates: vc.candidates.length } });

    // 5. validate + persist
    current = "validate";
    step(runId, "validate", "running");
    const counts = persistAnalysis(project, v.extract, vr.relationships, vc.candidates);
    step(runId, "validate", "done", {
      counts: { merged: v.report.mergedCharacters, droppedRefs: v.report.droppedRefs, droppedRelationships: vr.dropped, droppedCandidates: vc.dropped },
    });

    // 6. render
    current = "render";
    step(runId, "render", "done");
    emit(runId, { type: "done", data: { projectId, summary: counts } });
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
    step(runId, current, "failed", { detail: err.message });
    emit(runId, { type: "error", data: { code: err.code, message: err.message, step: current } });
  }
}

function persistAnalysis(project: Project, ex: ExtractOutputT, rels: RelateOutputT["relationships"], cands: StructureCandidateT[]) {
  return transaction(() => {
    clearAiData(project.id);
    if (!project.logline && ex.logline) updateProject(project.id, { logline: ex.logline });
    // 사용자가 만든 같은 이름 인물은 재사용
    const userChars = new Map(listCharacters(project.id).map((c) => [c.name.replace(/\s+/g, ""), c.id]));
    const keyToId = new Map<string, string>();
    for (const c of ex.characters) {
      const existing = userChars.get(c.name.replace(/\s+/g, ""));
      if (existing) keyToId.set(c.key, existing);
      else keyToId.set(c.key, createCharacter(project.id, { name: c.name, aliases: c.aliases, role: c.role, goal: c.goal, flaw: c.flaw, arc: c.arc, description: c.description }, "ai").id);
    }
    const ids = (keys: string[]) => keys.map((k) => keyToId.get(k)).filter((x): x is string => !!x);
    const evToId = new Map<string, string>();
    for (const e of ex.events) {
      evToId.set(e.key, createEvent(project.id, { title: e.title, summary: e.summary, chapterId: null, characterIds: ids(e.characterKeys), location: e.location, evidence: e.evidence }));
    }
    // user 관계가 이미 있는 쌍(방향 무관)에는 AI 관계를 만들지 않는다 (docs/02 §7.2 — 이어받은 관계 중복 방지)
    const pair = (a: string, b: string) => [a, b].sort().join("|");
    const userPairs = new Set(listRelationships(project.id).map((r) => pair(r.sourceId, r.targetId)));
    let skippedRelationships = 0;
    for (const r of rels) {
      if (userPairs.has(pair(keyToId.get(r.sourceKey)!, keyToId.get(r.targetKey)!))) {
        skippedRelationships++;
        continue;
      }
      createRelationship(
        project.id,
        { sourceId: keyToId.get(r.sourceKey)!, targetId: keyToId.get(r.targetKey)!, type: r.type, label: r.label, direction: r.direction, strength: r.strength, note: r.note, evidence: r.evidence, validFrom: r.validFrom, validTo: r.validTo, hidden: r.hidden },
        "ai",
      );
    }
    for (const c of cands) saveCandidate(project.id, c, keyToId, evToId);
    return { characters: ex.characters.length, events: ex.events.length, relationships: rels.length - skippedRelationships, structures: cands.length };
  });
}

function saveCandidate(projectId: string, c: StructureCandidateT, keyToId: Map<string, string>, evToId: Map<string, string>) {
  const ids = (keys: string[], m: Map<string, string>) => keys.map((k) => m.get(k)).filter((x): x is string => !!x);
  createStructure(projectId, {
    templateType: c.templateType,
    title: c.title || TEMPLATE_LABEL[c.templateType],
    reason: c.reason,
    recommended: c.recommended,
    acts: c.acts,
    chapters: c.chapters.map((ch) => ({
      actIndex: ch.actIndex,
      title: ch.title,
      summary: ch.summary,
      purpose: ch.purpose,
      beat: ch.beat,
      tension: ch.tension,
      povCharacterId: ch.povKey ? (keyToId.get(ch.povKey) ?? null) : null,
      characterIds: ids(ch.characterKeys, keyToId),
      eventIds: ids(ch.eventKeys, evToId),
      proposed: ch.proposed,
    })),
  });
}

/** “다른 구조 더 보기”: 저장된 인물·사건으로 structure 단계만 다시 실행해 후보를 추가 (F4). */
export function startMoreStructures(projectId: string, template: TemplateType | null): string {
  const runId = uid();
  openRun(runId, projectId);
  void (async () => {
    try {
      const project = getProject(projectId);
      const story = getLatestStory(projectId);
      if (!project || !story) throw new AiError("INTERNAL", "프로젝트 또는 스토리가 없습니다");
      const existing = new Set(listStructures(projectId).map((s) => s.templateType));
      const all: TemplateType[] = ["threeAct", "heroJourney", "kishotenketsu", "saveTheCat"];
      const want = template ?? all.find((t) => !existing.has(t)) ?? null;
      if (!want) throw new AiError("INTERNAL", "추가할 수 있는 템플릿이 없습니다");
      const chars = listCharacters(projectId);
      const events = listEvents(projectId);
      const keyToId = new Map<string, string>();
      const charBrief = chars.map((c, i) => {
        keyToId.set(`c${i + 1}`, c.id);
        return { key: `c${i + 1}`, name: c.name, role: c.role };
      });
      const evToId = new Map<string, string>();
      const evBrief = events.map((e, i) => {
        evToId.set(`e${i + 1}`, e.id);
        return { key: `e${i + 1}`, title: e.title, summary: e.summary };
      });
      step(runId, "structure", "running", { detail: TEMPLATE_LABEL[want] });
      const text = story.synopsis || story.rawText;
      const r = await callStructured({ project, runId, kind: "analyze", step: "structure", ...structurePrompt(metaOf(project), text, charBrief, evBrief, [want]) });
      const keys = new Set(keyToId.keys());
      const vc = validateCandidates(
        [{ ...(r.data.candidates.find((c) => c.templateType === want) ?? r.data.candidates[0]), templateType: want, title: TEMPLATE_LABEL[want] }],
        (ks) => ks.filter((k) => keys.has(k)),
        (k) => (keys.has(k) ? k : null),
        new Set(evToId.keys()),
        { requireRecommended: false },
      );
      if (!vc.candidates.length) throw new AiError("AI_OUTPUT_INVALID", "유효한 구조안이 없습니다");
      transaction(() => saveCandidate(projectId, vc.candidates[0], keyToId, evToId));
      step(runId, "structure", r.cached ? "cached" : "done");
      emit(runId, { type: "done", data: { projectId } });
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
      step(runId, "structure", "failed", { detail: err.message });
      emit(runId, { type: "error", data: { code: err.code, message: err.message, step: "structure" } });
    }
  })();
  return runId;
}

export function saveStoryInput(projectId: string, rawText: string) {
  if (rawText.length > MAX_STORY_LEN) throw new AiError("INTERNAL", `스토리는 최대 ${MAX_STORY_LEN.toLocaleString()}자까지 입력할 수 있습니다`);
  return addStory(projectId, rawText);
}
