import { getDb, j, now, pj, uid } from "../db";
import type { AiJob, PipelineStep } from "@/lib/types";

type Row = Record<string, unknown>;

function mapJob(r: Row): AiJob & { runId: string } {
  return {
    id: String(r.id),
    runId: String(r.run_id),
    projectId: String(r.project_id),
    kind: r.kind as AiJob["kind"],
    step: r.step as PipelineStep,
    status: r.status as AiJob["status"],
    provider: String(r.provider),
    model: String(r.model),
    inputTokens: Number(r.input_tokens),
    outputTokens: Number(r.output_tokens),
    durationMs: Number(r.duration_ms),
    inputHash: String(r.input_hash),
    attempts: Number(r.attempts),
    error: r.error ? String(r.error) : null,
    createdAt: String(r.created_at),
  };
}

export function createJob(j0: { runId: string; projectId: string; kind: AiJob["kind"]; step: PipelineStep; provider?: string; model?: string; inputHash?: string }) {
  const id = uid();
  getDb()
    .prepare("INSERT INTO ai_jobs (id, project_id, run_id, kind, step, status, provider, model, input_hash, created_at) VALUES (?,?,?,?,?, 'running', ?,?,?,?)")
    .run(id, j0.projectId, j0.runId, j0.kind, j0.step, j0.provider ?? "", j0.model ?? "", j0.inputHash ?? "", now());
  return id;
}

export function finishJob(
  id: string,
  r: { status: AiJob["status"]; provider?: string; model?: string; inputTokens?: number; outputTokens?: number; durationMs?: number; attempts?: number; error?: string | null; output?: unknown },
) {
  getDb()
    .prepare(
      `UPDATE ai_jobs SET status = ?, provider = COALESCE(?, provider), model = COALESCE(?, model), input_tokens = ?, output_tokens = ?, duration_ms = ?, attempts = ?, error = ?, output_json = ? WHERE id = ?`,
    )
    .run(r.status, r.provider ?? null, r.model ?? null, r.inputTokens ?? 0, r.outputTokens ?? 0, r.durationMs ?? 0, r.attempts ?? 0, r.error ?? null, r.output === undefined ? null : j(r.output), id);
}

/** 캐시 조회 (A13): 같은 입력 해시의 성공 결과. */
export function findCachedOutput(inputHash: string): unknown | undefined {
  const r = getDb()
    .prepare("SELECT output_json FROM ai_jobs WHERE input_hash = ? AND status = 'done' AND output_json IS NOT NULL ORDER BY created_at DESC LIMIT 1")
    .get(inputHash) as { output_json: string } | undefined;
  return r ? pj(r.output_json, undefined) : undefined;
}

export function listRunJobs(runId: string) {
  return (getDb().prepare("SELECT * FROM ai_jobs WHERE run_id = ? ORDER BY created_at, rowid").all(runId) as Row[]).map(mapJob);
}

export function runProjectId(runId: string): string | null {
  const r = getDb().prepare("SELECT project_id FROM ai_jobs WHERE run_id = ? LIMIT 1").get(runId) as { project_id: string } | undefined;
  return r?.project_id ?? null;
}

export function latestRun(projectId: string, kind: AiJob["kind"] = "analyze") {
  const r = getDb().prepare("SELECT run_id FROM ai_jobs WHERE project_id = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(projectId, kind) as { run_id: string } | undefined;
  return r?.run_id ?? null;
}
