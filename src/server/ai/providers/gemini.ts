import { GoogleGenAI } from "@google/genai";
import { AiError, cancelledError, type GenerateRequest, type LlmProvider } from "../types";
import { getKey } from "../env";
import { toJsonSchema } from "../json";

function client() {
  const apiKey = getKey("gemini");
  if (!apiKey) throw new AiError("PROVIDER_UNAVAILABLE", "GEMINI_API_KEY 가 설정되지 않았습니다. 설정 화면에서 키를 저장하세요.");
  return new GoogleGenAI({ apiKey });
}

export const geminiProvider: LlmProvider = {
  id: "gemini",
  async generateStructured(req: GenerateRequest) {
    const model = req.model || "gemini-2.5-flash";
    try {
      const res = await client().models.generateContent({
        model,
        contents: req.prompt,
        config: {
          systemInstruction: req.system,
          responseMimeType: "application/json",
          responseJsonSchema: toJsonSchema(req.schema),
          httpOptions: { timeout: req.timeoutMs },
          abortSignal: req.signal,
          ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
        },
      });
      const text = res.text ?? "";
      if (!text) throw new AiError("AI_OUTPUT_INVALID", "빈 응답");
      return {
        data: JSON.parse(text),
        model,
        usage: res.usageMetadata ? { inputTokens: res.usageMetadata.promptTokenCount ?? 0, outputTokens: res.usageMetadata.candidatesTokenCount ?? 0 } : undefined,
      };
    } catch (e) {
      if (e instanceof AiError) throw e;
      if (req.signal?.aborted) throw cancelledError();
      if (e instanceof SyntaxError) throw new AiError("AI_OUTPUT_INVALID", `JSON 파싱 실패: ${e.message}`);
      throw new AiError("PROVIDER_UNAVAILABLE", `Gemini API 오류: ${(e as Error).message.slice(0, 200)}`);
    }
  },
  async healthCheck() {
    if (!getKey("gemini")) return { ok: false, detail: "API 키 미설정" };
    try {
      await client().models.list({ config: { pageSize: 1 } });
      return { ok: true, detail: "키 확인됨" };
    } catch (e) {
      return { ok: false, detail: `연결 실패: ${(e as Error).message.slice(0, 80)}` };
    }
  },
};
