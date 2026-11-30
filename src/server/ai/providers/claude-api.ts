import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiError, cancelledError, type GenerateRequest, type LlmProvider } from "../types";
import { getKey } from "../env";

function client() {
  const apiKey = getKey("claude-api");
  if (!apiKey) throw new AiError("PROVIDER_UNAVAILABLE", "ANTHROPIC_API_KEY 가 설정되지 않았습니다. 설정 화면에서 키를 저장하세요.");
  return new Anthropic({ apiKey, maxRetries: 2 });
}

export const claudeApi: LlmProvider = {
  id: "claude-api",
  async generateStructured(req: GenerateRequest) {
    const model = req.model || "claude-opus-5-5";
    try {
      // 구조화 출력(output_config.format). 강제 tool_choice는 현 모델에서 400이라 쓰지 않는다.
      // 서버 측 fallback: 안전 분류기 거절 시 다른 모델로 자동 재시도.
      const res = await client().beta.messages.parse(
        {
          model,
          max_tokens: req.maxOutputTokens ?? 16000,
          system: req.system,
          messages: [{ role: "user", content: req.prompt }],
          output_config: { effort: "medium", format: betaZodOutputFormat(req.schema) },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { timeout: req.timeoutMs, signal: req.signal },
      );
      if (res.stop_reason === "refusal") throw new AiError("AI_REFUSED", "모델이 요청을 거절했습니다");
      if (res.stop_reason === "max_tokens") throw new AiError("AI_OUTPUT_INVALID", "출력이 max_tokens 에서 잘렸습니다");
      const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const data = res.parsed_output ?? JSON.parse(text);
      return { data, model: res.model, usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
    } catch (e) {
      if (e instanceof AiError) throw e;
      if (e instanceof Anthropic.APIUserAbortError || req.signal?.aborted) throw cancelledError();
      if (e instanceof Anthropic.AuthenticationError) throw new AiError("PROVIDER_UNAVAILABLE", "Anthropic API 키가 유효하지 않습니다");
      if (e instanceof Anthropic.RateLimitError) throw new AiError("PROVIDER_UNAVAILABLE", "Anthropic API 요청 한도 초과");
      if (e instanceof Anthropic.APIConnectionTimeoutError) throw new AiError("TIMEOUT", "Anthropic API 시간 초과");
      if (e instanceof Anthropic.APIError) throw new AiError("PROVIDER_UNAVAILABLE", `Anthropic API 오류: ${e.message}`);
      if (e instanceof SyntaxError) throw new AiError("AI_OUTPUT_INVALID", `JSON 파싱 실패: ${e.message}`);
      throw e;
    }
  },
  async healthCheck() {
    if (!getKey("claude-api")) return { ok: false, detail: "API 키 미설정" };
    try {
      await client().models.list({ limit: 1 });
      return { ok: true, detail: "키 확인됨" };
    } catch (e) {
      return { ok: false, detail: e instanceof Anthropic.AuthenticationError ? "API 키가 유효하지 않음" : `연결 실패: ${(e as Error).message.slice(0, 80)}` };
    }
  },
};
