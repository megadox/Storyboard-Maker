import OpenAI from "openai";
import { AiError, cancelledError, type GenerateRequest, type LlmProvider } from "../types";
import { getKey } from "../env";
import { toJsonSchema } from "../json";

function client() {
  const apiKey = getKey("openai");
  if (!apiKey) throw new AiError("PROVIDER_UNAVAILABLE", "OPENAI_API_KEY 가 설정되지 않았습니다. 설정 화면에서 키를 저장하세요.");
  return new OpenAI({ apiKey, maxRetries: 2 });
}

export const openaiProvider: LlmProvider = {
  id: "openai",
  async generateStructured(req: GenerateRequest) {
    const model = req.model || "gpt-5";
    try {
      const res = await client().chat.completions.create(
        {
          model,
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.prompt },
          ],
          response_format: { type: "json_schema", json_schema: { name: req.schemaName, schema: toJsonSchema(req.schema), strict: false } },
          ...(req.maxOutputTokens ? { max_completion_tokens: req.maxOutputTokens } : {}),
        },
        { timeout: req.timeoutMs, signal: req.signal },
      );
      const choice = res.choices[0];
      if (choice?.message?.refusal) throw new AiError("AI_REFUSED", "모델이 요청을 거절했습니다");
      const text = choice?.message?.content ?? "";
      return {
        data: JSON.parse(text),
        model: res.model,
        usage: res.usage ? { inputTokens: res.usage.prompt_tokens, outputTokens: res.usage.completion_tokens } : undefined,
      };
    } catch (e) {
      if (e instanceof AiError) throw e;
      if (e instanceof OpenAI.APIUserAbortError || req.signal?.aborted) throw cancelledError();
      if (e instanceof SyntaxError) throw new AiError("AI_OUTPUT_INVALID", `JSON 파싱 실패: ${e.message}`);
      if (e instanceof OpenAI.APIError) throw new AiError("PROVIDER_UNAVAILABLE", `OpenAI API 오류: ${e.message}`);
      throw e;
    }
  },
  async healthCheck() {
    if (!getKey("openai")) return { ok: false, detail: "API 키 미설정" };
    try {
      await client().models.list();
      return { ok: true, detail: "키 확인됨" };
    } catch (e) {
      return { ok: false, detail: `연결 실패: ${(e as Error).message.slice(0, 80)}` };
    }
  },
};
