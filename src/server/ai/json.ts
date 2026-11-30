import { z } from "zod";

/** 모델 응답 문자열에서 첫 JSON 객체를 꺼낸다. 코드펜스·앞뒤 잡음 허용. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    /* 계속 */
  }
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {
      /* 계속 */
    }
  }
  const start = trimmed.indexOf("{");
  if (start < 0) throw new Error("JSON 객체를 찾지 못했습니다");
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return JSON.parse(trimmed.slice(start, i + 1));
    }
  }
  throw new Error("JSON 객체가 닫히지 않았습니다");
}

/** 제공자에 넘길 JSON Schema. `$schema` 키는 일부 API가 거부하므로 뺀다. */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

/** zod 오류를 재시도 프롬프트에 붙일 짧은 요약으로. */
export function summarizeZodError(err: z.ZodError, max = 8): string {
  return err.issues
    .slice(0, max)
    .map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}
