import { describe, expect, it } from "vitest";
import { extractJson, toJsonSchema } from "@/server/ai/json";
import { ExtractOutput } from "@/lib/schemas";

describe("extractJson", () => {
  it("순수 JSON", () => expect(extractJson('{"a":1}')).toEqual({ a: 1 }));
  it("코드펜스", () => expect(extractJson('결과입니다\n```json\n{"a":[1,2]}\n```\n끝')).toEqual({ a: [1, 2] }));
  it("앞뒤 잡음 + 문자열 속 중괄호", () => expect(extractJson('여기: {"s":"a}b{","n":{"x":1}} 감사합니다')).toEqual({ s: "a}b{", n: { x: 1 } }));
  it("JSON 없음", () => expect(() => extractJson("없음")).toThrow());
});

describe("toJsonSchema", () => {
  it("$schema 제거, object 타입", () => {
    const s = toJsonSchema(ExtractOutput);
    expect(s.$schema).toBeUndefined();
    expect(s.type).toBe("object");
  });
});
