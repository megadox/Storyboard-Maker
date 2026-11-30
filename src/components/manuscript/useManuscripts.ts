"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, post, put } from "@/lib/api";
import type { ManuscriptOverview, StyleSettings, WritePlan } from "@/lib/types";

export interface ChapterProgress {
  status: "running" | "done" | "cached" | "failed" | "skipped";
  part?: number;
  parts?: number;
  detail?: string;
}

export interface RewriteResult {
  chapterId: string;
  manuscriptId: string;
  baseId: string;
  start: number;
  end: number;
  replacement: string;
  note: string;
}

export interface WriteRunState {
  runId: string | null;
  kind: "write" | "rewrite" | null;
  progress: Record<string, ChapterProgress>;
  error: { code: string; message: string; chapterId?: string } | null;
  summary: { written: number; skipped: number } | null;
  rewrite: RewriteResult | null;
}

const idle: WriteRunState = { runId: null, kind: null, progress: {}, error: null, summary: null, rewrite: null };

/** 원고 뷰 상태 (S6): 장별 원고 개요 + 집필 작업 SSE 구독 */
export function useManuscripts(projectId: string) {
  const [overview, setOverview] = useState<ManuscriptOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<WriteRunState>(idle);
  const [tick, setTick] = useState(0); // 원고가 새로 생길 때마다 증가 → 편집기·버전 목록 새로 읽기
  const esRef = useRef<EventSource | null>(null);

  const reload = useCallback(async () => {
    try {
      const o = await api<ManuscriptOverview>(`/api/projects/${projectId}/manuscripts`);
      setOverview(o);
      return o;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, [projectId]);

  const subscribe = useCallback(
    (runId: string, kind: "write" | "rewrite") => {
      esRef.current?.close();
      setRun({ ...idle, runId, kind });
      const es = new EventSource(`/api/jobs/${runId}/events`);
      esRef.current = es;
      es.addEventListener("step", (e) => {
        const d = JSON.parse((e as MessageEvent).data);
        if (!d.chapterId) return;
        setRun((r) => ({ ...r, progress: { ...r.progress, [d.chapterId]: { status: d.status, part: d.part, parts: d.parts, detail: d.detail } } }));
      });
      es.addEventListener("partial", (e) => {
        const d = JSON.parse((e as MessageEvent).data);
        if (d.rewrite && d.manuscript) {
          setRun((r) => ({ ...r, rewrite: { chapterId: d.manuscript.chapterId, manuscriptId: d.manuscript.id, ...d.rewrite } }));
        }
        void reload();
        setTick((t) => t + 1);
      });
      es.addEventListener("done", (e) => {
        const d = JSON.parse((e as MessageEvent).data);
        setRun((r) => ({ ...r, runId: null, summary: d.summary ?? null }));
        es.close();
        void reload();
        setTick((t) => t + 1);
      });
      es.addEventListener("error", (e) => {
        const raw = (e as MessageEvent).data;
        if (!raw) return; // 연결 끊김 — 자동 재연결(서버가 기록 재전송)
        const d = JSON.parse(raw);
        setRun((r) => ({ ...r, runId: null, error: d }));
        es.close();
        void reload();
        setTick((t) => t + 1);
      });
    },
    [reload],
  );

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 최초 로드
    void reload().then((o) => {
      // 새로고침해도 진행 중인 집필을 이어서 보여 준다
      if (alive && o?.activeRunId) subscribe(o.activeRunId, "write");
    });
    return () => {
      alive = false;
      esRef.current?.close();
    };
  }, [reload, subscribe]);

  const actions = useMemo(
    () => ({
      plan: (overwrite: boolean, chapterIds?: string[]) =>
        api<{ plan: WritePlan }>(`/api/projects/${projectId}/write?overwrite=${overwrite ? 1 : 0}${chapterIds?.length ? `&chapterIds=${chapterIds.join(",")}` : ""}`).then((r) => r.plan),
      write: async (req: { chapterIds?: string[]; overwrite: boolean; instruction: string }) => {
        const r = await post<{ runId: string }>(`/api/projects/${projectId}/write`, req);
        subscribe(r.runId, "write");
        return r.runId;
      },
      rewrite: async (chapterId: string, req: { instruction: string; range: { start: number; end: number }; baseVersionId: string | null }) => {
        const r = await post<{ runId: string }>(`/api/chapters/${chapterId}/rewrite`, req);
        subscribe(r.runId, "rewrite");
        return r.runId;
      },
      cancel: async () => {
        if (run.runId) await post(`/api/jobs/${run.runId}/cancel`);
      },
      saveStyle: async (style: StyleSettings) => {
        await put(`/api/projects/${projectId}/style`, style);
        await reload();
      },
      setCurrent: async (manuscriptId: string) => {
        await post(`/api/manuscripts/${manuscriptId}/current`);
        await reload();
        setTick((t) => t + 1);
      },
      resummarize: async (manuscriptId: string) => {
        await post(`/api/manuscripts/${manuscriptId}/summarize`);
        await reload();
      },
      toSuggestion: (manuscriptId: string) => post(`/api/manuscripts/${manuscriptId}/to-suggestion`),
      clearRunResult: () => setRun((r) => (r.runId ? r : idle)),
    }),
    [projectId, subscribe, reload, run.runId],
  );

  return { overview, error, setError, run, tick, reload, actions };
}

export type Manuscripts = ReturnType<typeof useManuscripts>;
