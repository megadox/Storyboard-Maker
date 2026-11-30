"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, del, patch, post } from "@/lib/api";
import type { Chapter, Character, ConsistencyIssue, DetailOptions, ProjectBundle, Relationship, Scene, Structure } from "@/lib/types";

export type Selection = { type: "character" | "relationship" | "chapter"; id: string } | null;

export function useWorkspace(projectId: string) {
  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [issues, setIssues] = useState<ConsistencyIssue[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [b, c] = await Promise.all([api<ProjectBundle>(`/api/projects/${projectId}`), api<{ issues: ConsistencyIssue[] }>(`/api/projects/${projectId}/consistency`)]);
      setBundle(b);
      setIssues(c.issues);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 로드
    void reload();
  }, [reload]);

  /** API 호출 후 다시 읽기. 실패는 화면 오류로. */
  const act = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        const r = await fn();
        await reload();
        return r;
      } catch (e) {
        setError((e as Error).message);
        await reload();
        return undefined;
      }
    },
    [reload],
  );

  const structure: Structure | null = useMemo(() => bundle?.structures.find((s) => s.id === bundle.project.selectedStructureId) ?? null, [bundle]);
  const acts = useMemo(() => {
    const n = Math.max(structure?.acts.length ?? 0, ...(bundle?.chapters.map((c) => c.actIndex + 1) ?? [1]), 1);
    return Array.from({ length: n }, (_, i) => structure?.acts[i] ?? { index: i, name: `${i + 1}막`, ratio: 0 });
  }, [structure, bundle]);

  const actions = useMemo(
    () => ({
      addCharacter: (name: string) => act(() => post<{ character: Character }>(`/api/projects/${projectId}/characters`, { name })),
      updateCharacter: (id: string, p: Partial<Character>) => act(() => patch(`/api/characters/${id}`, p)),
      deleteCharacter: (id: string) => act(() => del(`/api/characters/${id}`)),
      addRelationship: (sourceId: string, targetId: string) => act(() => post<{ relationship: Relationship }>(`/api/projects/${projectId}/relationships`, { sourceId, targetId, label: "관계" })),
      updateRelationship: (id: string, p: Partial<Relationship>) => act(() => patch(`/api/relationships/${id}`, p)),
      deleteRelationship: (id: string) => act(() => del(`/api/relationships/${id}`)),
      addChapter: (actIndex: number) => act(() => post<{ chapter: Chapter }>(`/api/projects/${projectId}/chapters`, { actIndex, title: "새 장" })),
      updateChapter: (id: string, p: Partial<Chapter>) => act(() => patch(`/api/chapters/${id}`, p)),
      deleteChapter: (id: string) => act(() => del(`/api/chapters/${id}`)),
      reorder: (items: { id: string; actIndex: number; orderIndex: number }[]) => act(() => post(`/api/projects/${projectId}/chapters/reorder`, { items })),
      suggestion: (id: string, action: "adopt" | "dismiss" | "retry") => act(() => post<{ runId?: string }>(`/api/suggestions/${id}/${action}`)),
      // 장 세분화 — 씬 (docs/02 §9.3)
      detail: (chapterId: string, o: DetailOptions) => post<{ runId: string }>(`/api/chapters/${chapterId}/detail`, o),
      addScene: (chapterId: string) => act(() => post<{ scene: Scene }>(`/api/chapters/${chapterId}/scenes`, { title: "새 씬" })),
      updateScene: (id: string, p: Partial<Scene>) => act(() => patch(`/api/scenes/${id}`, p)),
      deleteScene: (id: string) => act(() => del(`/api/scenes/${id}`)),
      reorderScenes: (chapterId: string, ids: string[]) => act(() => post(`/api/chapters/${chapterId}/scenes/reorder`, { ids })),
      clearScenes: (chapterId: string) => act(() => del(`/api/chapters/${chapterId}/scenes`)),
      regenerate: (targetType: "chapter" | "character", targetIds: string[], instruction: string) =>
        post<{ runId: string }>(`/api/projects/${projectId}/regenerate`, { targetType, targetIds, instruction }),
    }),
    [act, projectId],
  );

  return { bundle, setBundle, issues, error, setError, reload, structure, acts, actions };
}

export type Workspace = ReturnType<typeof useWorkspace>;
