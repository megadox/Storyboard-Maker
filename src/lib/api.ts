/** 화면 → /api 호출 헬퍼 (클라이언트 전용). */
import type { ApiErrorBody } from "./types";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const e = (data as ApiErrorBody).error;
    throw new ApiError(e?.code ?? "INTERNAL", e?.message ?? `요청 실패 (${res.status})`, res.status);
  }
  return data as T;
}

export const patch = <T = unknown>(url: string, json: unknown) => api<T>(url, { method: "PATCH", json });
export const post = <T = unknown>(url: string, json: unknown = {}) => api<T>(url, { method: "POST", json });
export const put = <T = unknown>(url: string, json: unknown) => api<T>(url, { method: "PUT", json });
export const del = <T = unknown>(url: string) => api<T>(url, { method: "DELETE" });
