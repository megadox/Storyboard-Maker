"use client";
import { useEffect, useRef, useState } from "react";

export interface StepState {
  status: "pending" | "running" | "done" | "cached" | "failed";
  detail?: string;
  counts?: Record<string, number>;
}

export interface RunState {
  steps: Record<string, StepState>;
  partial: Record<string, unknown>;
  done: boolean;
  /** done 이벤트 데이터 (예: 이어 만들기의 newProjectId) */
  result: Record<string, unknown> | null;
  error: { code: string; message: string; step?: string } | null;
}

const initial = (): RunState => ({ steps: {}, partial: {}, done: false, result: null, error: null });

/** SSE 구독 훅: /api/jobs/:runId/events */
export function useRun(runId: string | null, onDone?: (result: Record<string, unknown>) => void): RunState {
  const [state, setState] = useState<RunState>(initial);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    if (!runId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 새 run 구독 시작 시 초기화
    setState(initial());
    const es = new EventSource(`/api/jobs/${runId}/events`);
    es.addEventListener("step", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setState((s) => ({ ...s, steps: { ...s.steps, [d.step]: { status: d.status, detail: d.detail, counts: d.counts ?? s.steps[d.step]?.counts } } }));
    });
    es.addEventListener("partial", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setState((s) => ({ ...s, partial: { ...s.partial, ...d } }));
    });
    es.addEventListener("done", (e) => {
      const raw = (e as MessageEvent).data;
      const d = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
      setState((s) => ({ ...s, done: true, result: d }));
      es.close();
      doneRef.current?.(d);
    });
    es.addEventListener("error", (e) => {
      const raw = (e as MessageEvent).data;
      if (raw) {
        const d = JSON.parse(raw);
        setState((s) => ({ ...s, error: d }));
        es.close();
      }
      // 데이터 없는 error 는 네트워크 끊김 — EventSource 가 자동 재연결(서버가 기록 재전송)
    });
    return () => es.close();
  }, [runId]);

  return state;
}
