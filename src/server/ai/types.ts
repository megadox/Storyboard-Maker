import type { z } from "zod";
import type { ImageProviderId, PipelineStep, ProviderId } from "@/lib/types";

export interface GenerateRequest {
  step: PipelineStep;
  system: string;
  prompt: string;
  schema: z.ZodType;
  schemaName: string;
  model?: string;
  timeoutMs: number;
  /** 출력 토큰 상한. 없으면 제공자 기본값 (집필 단계는 크게 준다, docs/02 §6.3) */
  maxOutputTokens?: number;
  /** 취소 (docs/02 §6.4). 어댑터는 진행 중인 호출을 중단하고 CANCELLED 를 던진다 */
  signal?: AbortSignal;
}

export interface GenerateResult {
  data: unknown;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface LlmProvider {
  id: ProviderId;
  generateStructured(req: GenerateRequest): Promise<GenerateResult>;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
}

export type AiErrorCode = "PROVIDER_UNAVAILABLE" | "AI_OUTPUT_INVALID" | "AI_REFUSED" | "TIMEOUT" | "CANCELLED" | "INTERNAL";

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export const cancelledError = () => new AiError("CANCELLED", "작업이 취소되었습니다");

// ───────── 이미지 제공자 (M13, docs/02 §10.2) ─────────
export interface ImageRequest {
  prompt: string;
  /** "16:9" 등. 제공자가 정확히 지키지 못할 수 있다 */
  aspect: string;
  model?: string;
  /** 참조 이미지(PNG 절대 경로). 순서대로 ref-1.png, ref-2.png … 로 첨부된다 */
  references?: string[];
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface ImageResult {
  /** PNG 바이트 */
  bytes: Buffer;
  width: number;
  height: number;
  model: string;
}

export interface ImageProvider {
  id: ImageProviderId;
  generateImage(req: ImageRequest): Promise<ImageResult>;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
}
