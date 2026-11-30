/** 작업(run) 진행 이벤트 버스. 기록을 남겨 SSE 재연결 시 재전송한다 (A15). */
import { EventEmitter } from "node:events";

export type RunKind = "analyze" | "regenerate" | "write" | "derive" | "detail";

export type StepStatus = "running" | "done" | "cached" | "failed" | "skipped";

export type RunEvent =
  | {
      type: "step";
      data: {
        step: string;
        status: StepStatus;
        detail?: string;
        counts?: Record<string, number>;
        /** 집필 작업(M9): 장 단위 진행 */
        chapterId?: string;
        chapterNo?: number;
        part?: number;
        parts?: number;
      };
    }
  | { type: "partial"; data: Record<string, unknown> }
  | { type: "done"; data: { projectId: string; summary?: Record<string, number>; newProjectId?: string; chapterId?: string; suggestionId?: string } }
  | { type: "error"; data: { code: string; message: string; step?: string; chapterId?: string } };

interface RunState {
  history: RunEvent[];
  finished: boolean;
  emitter: EventEmitter;
  createdAt: number;
  projectId: string;
  kind: RunKind;
  abort: AbortController;
}

const g = globalThis as unknown as { __runs?: Map<string, RunState> };
const runs: Map<string, RunState> = (g.__runs ??= new Map<string, RunState>());

export function openRun(runId: string, projectId: string, kind: RunKind = "analyze") {
  const st: RunState = { history: [], finished: false, emitter: new EventEmitter(), createdAt: Date.now(), projectId, kind, abort: new AbortController() };
  st.emitter.setMaxListeners(50);
  runs.set(runId, st);
  // 오래된 run 정리(1시간)
  for (const [id, r] of runs) if (r.finished && Date.now() - r.createdAt > 3600_000) runs.delete(id);
  return st;
}

export function emit(runId: string, ev: RunEvent) {
  const st = runs.get(runId);
  if (!st) return;
  st.history.push(ev);
  if (ev.type === "done" || ev.type === "error") st.finished = true;
  st.emitter.emit("event", ev);
}

export function getRun(runId: string) {
  return runs.get(runId) ?? null;
}

/** 기록 재생 후 새 이벤트 구독. 반환 함수로 해제. */
export function subscribe(runId: string, fn: (ev: RunEvent) => void): (() => void) | null {
  const st = runs.get(runId);
  if (!st) return null;
  for (const ev of st.history) fn(ev);
  if (st.finished) return () => {};
  st.emitter.on("event", fn);
  return () => st.emitter.off("event", fn);
}

/** 진행 중인 run ID (프로젝트당 하나). kind 를 주면 그 종류만. */
export function activeRun(projectId: string, kind?: RunKind): string | null {
  for (const [id, r] of runs) if (!r.finished && r.projectId === projectId && (!kind || r.kind === kind)) return id;
  return null;
}

/** 취소 요청 (docs/02 §6.4). 진행 중인 LLM 호출에 abort 신호를 보낸다. */
export function cancelRun(runId: string): boolean {
  const st = runs.get(runId);
  if (!st || st.finished) return false;
  st.abort.abort();
  return true;
}

export function runSignal(runId: string): AbortSignal | undefined {
  return runs.get(runId)?.abort.signal;
}
