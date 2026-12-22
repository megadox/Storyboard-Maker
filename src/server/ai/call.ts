import { createHash } from "node:crypto";
import type { z } from "zod";
import type { PipelineStep, Project, ProviderId, Settings } from "@/lib/types";
import { PROVIDER_IDS } from "@/lib/types";
import { STEP_SCHEMAS, type LlmStep } from "@/lib/schemas";
import { getSettings } from "../repo/settings";
import { createJob, finishJob, findCachedOutput } from "../repo/jobs";
import { getProvider } from "./providers";
import { AiError, cancelledError } from "./types";
import { summarizeZodError } from "./json";
import { PROMPT_VERSION } from "./prompts";

export interface ResolvedProvider {
  provider: ProviderId;
  model: string;
}

/** 단계별 설정 → 프로젝트 덮어쓰기 → 전역 기본 (docs/02 §2.3). */
export function resolveProvider(step: LlmStep, project: Pick<Project, "providerOverride"> | null, settings: Settings = getSettings()): ResolvedProvider {
  const forced = process.env.STORYBOARD_FORCE_PROVIDER as ProviderId | undefined;
  if (forced && PROVIDER_IDS.includes(forced)) return { provider: forced, model: settings.models[forced] ?? "" };
  const stepCfg = settings.stepProviders[step];
  const provider = stepCfg?.provider ?? project?.providerOverride?.provider ?? settings.defaultProvider;
  const model = stepCfg?.model || (provider === project?.providerOverride?.provider ? project?.providerOverride?.model : "") || settings.models[provider] || "";
  return { provider, model };
}

// ───────── 동시 실행 제한 ─────────
const g = globalThis as unknown as { __aiSlots?: { active: number; waiters: (() => void)[] } };
const slots = (g.__aiSlots ??= { active: 0, waiters: [] });
async function acquire(limit: number) {
  if (slots.active < limit) {
    slots.active++;
    return;
  }
  await new Promise<void>((r) => slots.waiters.push(r));
  slots.active++;
}
function release() {
  slots.active--;
  slots.waiters.shift()?.();
}

export interface CallOptions<S extends LlmStep> {
  step: S;
  system: string;
  prompt: string;
  project: Pick<Project, "id" | "providerOverride">;
  runId: string;
  kind: "analyze" | "regenerate" | "write" | "derive" | "detail" | "appearance";
  useCache?: boolean;
  onAttempt?: (attempt: number) => void;
  /** 스키마 통과 후 추가 로컬 검증. 문제가 있으면 메시지를 돌려주고, 그 메시지로 재시도한다 (예: 분량 부족) */
  validate?: (data: z.infer<(typeof STEP_SCHEMAS)[S]>) => string | null;
  /**
   * 되도록 지킬 조건. validate 처럼 메시지로 재시도하지만, 끝까지 못 지켜도 실패시키지 않고
   * 마지막으로 validate 를 통과한 결과를 쓴다 (예: 씬 구분선 개수)
   */
  prefer?: (data: z.infer<(typeof STEP_SCHEMAS)[S]>) => string | null;
  signal?: AbortSignal;
}

/** 집필 단계는 출력이 길다: 제한 시간·출력 상한을 따로 쓴다 (docs/02 §6.3). */
export const WRITE_STEPS: readonly LlmStep[] = ["write", "rewrite"];
export const WRITE_MAX_OUTPUT_TOKENS = 32000;

export interface CallResult<T> {
  data: T;
  cached: boolean;
  provider: ProviderId;
  model: string;
  attempts: number;
  durationMs: number;
}

/**
 * 모든 LLM 호출의 단일 관문: 제공자 해석 → 캐시 → 호출 → zod 검증 → 재시도 → ai_jobs 기록.
 */
export async function callStructured<S extends LlmStep>(opts: CallOptions<S>): Promise<CallResult<z.infer<(typeof STEP_SCHEMAS)[S]>>> {
  const settings = getSettings();
  const { provider, model } = resolveProvider(opts.step, opts.project, settings);
  const schema = STEP_SCHEMAS[opts.step] as z.ZodType;
  const inputHash = createHash("sha256")
    .update([PROMPT_VERSION, opts.step, provider, model, opts.system, opts.prompt].join("\u0000"))
    .digest("hex");
  const jobId = createJob({ runId: opts.runId, projectId: opts.project.id, kind: opts.kind, step: opts.step as PipelineStep, provider, model, inputHash });
  const started = Date.now();

  if (opts.useCache !== false) {
    const cached = findCachedOutput(inputHash);
    if (cached !== undefined) {
      const parsed = schema.safeParse(cached);
      if (parsed.success && !opts.validate?.(parsed.data as never) && !opts.prefer?.(parsed.data as never)) {
        finishJob(jobId, { status: "cached", provider, model, attempts: 0, durationMs: 0 });
        return { data: parsed.data as never, cached: true, provider, model, attempts: 0, durationMs: 0 };
      }
    }
  }

  const impl = getProvider(provider);
  const isWrite = WRITE_STEPS.includes(opts.step);
  const timeoutMs = (isWrite ? settings.cli.writeTimeoutSec : settings.cli.timeoutSec) * 1000;
  const maxAttempts = 1 + settings.cli.retries;
  let prompt = opts.prompt;
  let lastErr: AiError | null = null;
  let fallback: { data: unknown; model: string } | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let attempt = 0;
  await acquire(settings.cli.concurrency);
  try {
    for (attempt = 1; attempt <= maxAttempts; attempt++) {
      if (opts.signal?.aborted) {
        lastErr = cancelledError();
        break;
      }
      opts.onAttempt?.(attempt);
      try {
        const res = await impl.generateStructured({
          step: opts.step as PipelineStep,
          system: opts.system,
          prompt,
          schema,
          schemaName: opts.step,
          model: model || undefined,
          timeoutMs,
          maxOutputTokens: isWrite ? WRITE_MAX_OUTPUT_TOKENS : undefined,
          signal: opts.signal,
        });
        inputTokens += res.usage?.inputTokens ?? 0;
        outputTokens += res.usage?.outputTokens ?? 0;
        const parsed = schema.safeParse(res.data);
        const hardIssue = parsed.success ? (opts.validate?.(parsed.data as never) ?? null) : null;
        const softIssue = parsed.success && !hardIssue ? (opts.prefer?.(parsed.data as never) ?? null) : null;
        if (softIssue) fallback = { data: parsed.data, model: res.model || model };
        const localIssue = hardIssue ?? softIssue;
        if (parsed.success && !localIssue) {
          const durationMs = Date.now() - started;
          finishJob(jobId, { status: "done", provider, model: res.model || model, inputTokens, outputTokens, durationMs, attempts: attempt, output: parsed.data });
          return { data: parsed.data as never, cached: false, provider, model: res.model || model, attempts: attempt, durationMs };
        }
        lastErr = new AiError("AI_OUTPUT_INVALID", parsed.success ? `검증 실패: ${localIssue}` : `스키마 검증 실패:\n${summarizeZodError(parsed.error)}`);
      } catch (e) {
        lastErr = e instanceof AiError ? e : new AiError("INTERNAL", (e as Error).message);
        // 제공자 자체를 쓸 수 없거나 거절이면 재시도해도 소용없다.
        if (lastErr.code === "PROVIDER_UNAVAILABLE" || lastErr.code === "AI_REFUSED" || lastErr.code === "CANCELLED") break;
      }
      prompt = `${opts.prompt}\n\n## 이전 출력이 스키마를 위반했습니다\n${lastErr.message}\n위 문제를 고쳐 스키마에 맞는 JSON만 다시 출력하세요.`;
    }
  } finally {
    release();
  }
  if (fallback && lastErr?.code !== "CANCELLED") {
    const durationMs = Date.now() - started;
    const attempts = Math.min(attempt, maxAttempts);
    finishJob(jobId, { status: "done", provider, model: fallback.model, inputTokens, outputTokens, durationMs, attempts, output: fallback.data });
    return { data: fallback.data as never, cached: false, provider, model: fallback.model, attempts, durationMs };
  }
  const err = lastErr ?? new AiError("INTERNAL", "알 수 없는 오류");
  finishJob(jobId, { status: "failed", provider, model, inputTokens, outputTokens, durationMs: Date.now() - started, attempts: Math.min(attempt, maxAttempts), error: `${err.code}: ${err.message}` });
  throw err;
}
