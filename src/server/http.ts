import { NextResponse } from "next/server";
import { z } from "zod";
import { AiError } from "./ai/types";

/** 오류 응답 규약: { error: { code, message } } (docs/02 §0) */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "대상") => new HttpError(404, "NOT_FOUND", `${what}을(를) 찾을 수 없습니다`);
export const badRequest = (msg: string) => new HttpError(400, "BAD_REQUEST", msg);

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message } }, e.status);
      if (e instanceof AiError) return json({ error: { code: e.code, message: e.message } }, e.code === "PROVIDER_UNAVAILABLE" ? 503 : 500);
      console.error("[api]", (e as Error).message);
      return json({ error: { code: "INTERNAL", message: "서버 오류가 발생했습니다" } }, 500);
    }
  };
}

export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("JSON 본문이 필요합니다");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw badRequest(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}

export type Ctx<P extends string> = { params: Promise<Record<P, string>> };

/** 본문이 없어도 되는 요청용. 비어 있으면 {} 로 검증한다. */
export async function optionalBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text().catch(() => "");
  let raw: unknown = {};
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw badRequest("JSON 본문 형식이 올바르지 않습니다");
    }
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw badRequest(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}

export const conflictError = (msg: string) => new HttpError(409, "CONFLICT", msg);
