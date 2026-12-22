import { SCENE_BREAK } from "@/lib/scene-break";
import fs from "node:fs";
import path from "node:path";
import { AiError, cancelledError, type GenerateRequest, type LlmProvider } from "../types";

/**
 * 하네스용 결정적 제공자 (docs/04 §1).
 * fixtures/mock/<step>.json 을 반환. 지연: MOCK_DELAY_MS.
 * 오류 주입: MOCK_FAIL_STEP(해당 단계 첫 시도에 깨진 JSON),
 *   MOCK_FAIL_MATCH(프롬프트에 이 문자열이 있을 때만), MOCK_FAIL_ALWAYS=1(재시도도 계속 실패).
 * regenerate 는 프롬프트에 포함된 대상 ID를 픽스처의 {{TARGET_ID}} 자리에 넣는다.
 * write/rewrite 는 {{CHAPTER_TITLE}} 을 프롬프트의 "장 제목:" 으로 바꾸고,
 *   "목표 분량: 약 N자" 만큼 본문 문단을 반복해 늘린다(글자 수 검증 경로를 실제로 통과).
 * derive 는 {{SOURCE_TITLE}} 을 프롬프트의 원작 "제목:" 으로 바꾼다.
 * detail 은 {{CAST_1}}·{{CAST_2}} 를 프롬프트 "등장 인물:" 의 첫·둘째 인물 ID 로 바꾼다(없으면 null/빠짐).
 */
const failedOnce = new Set<string>();

export function mockFixture(step: string): unknown {
  const f = path.join(process.cwd(), "fixtures", "mock", `${step}.json`);
  if (!fs.existsSync(f)) throw new AiError("INTERNAL", `mock 픽스처 없음: ${step}`);
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(cancelledError());
      },
      { once: true },
    );
  });
}

function shouldFail(req: GenerateRequest) {
  if (process.env.MOCK_FAIL_STEP !== req.step) return false;
  const match = process.env.MOCK_FAIL_MATCH;
  if (match && !req.prompt.includes(match)) return false;
  if (process.env.MOCK_FAIL_ALWAYS === "1") return true;
  const failKey = `${req.step}:${req.prompt.length}`;
  if (req.prompt.includes("이전 출력이 스키마를 위반") || failedOnce.has(failKey)) return false;
  failedOnce.add(failKey);
  return true;
}

/** 본문 문단을 목표 글자 수까지 반복 */
function stretch(body: string, target: number) {
  const paras = body.split(/\n\n+/);
  const out: string[] = [];
  let len = 0;
  for (let i = 0; len < target; i++) {
    const p = paras[i % paras.length];
    out.push(p);
    len += p.length + 2;
  }
  return out.join("\n\n");
}

/**
 * 프롬프트가 요구한 만큼 씬 구분선을 문단 사이에 고르게 넣는다.
 * MOCK_BREAKS=once 는 첫 시도에서만, always 는 재시도에서도 구분선을 빠뜨린다.
 */
function withBreaks(body: string, prompt: string): string {
  const need = Number((prompt.match(/이번 파트에 넣을 구분선: 정확히 (\d+)개/) ?? prompt.match(/장 전체에 (\d+)개/) ?? prompt.match(/이 구간의 구분선: (\d+)개/))?.[1] ?? 0);
  const partial = /이번 파트에 넣을 구분선: 최대/.test(prompt);
  const mode = process.env.MOCK_BREAKS;
  if (!need || partial || mode === "always" || (mode === "once" && !prompt.includes("씬 구분선 개수 불일치"))) return body;
  const ps = body.split("\n\n");
  const at = new Set(Array.from({ length: need }, (_, k) => Math.max(k + 1, Math.floor(((k + 1) * ps.length) / (need + 1)))));
  return ps.flatMap((p, i) => (at.has(i) ? [SCENE_BREAK, p] : [p])).join("\n\n");
}

export const mockProvider: LlmProvider = {
  id: "mock",
  async generateStructured(req: GenerateRequest) {
    const delay = Number(process.env.MOCK_DELAY_MS || 0);
    if (delay > 0) await sleep(delay, req.signal);
    if (req.signal?.aborted) throw cancelledError();
    if (shouldFail(req)) return { data: { broken: true }, model: "mock-1" };
    let data = mockFixture(req.step);
    if (req.step === "regenerate") {
      const target = req.prompt.match(/대상 ID: ([\w-]+)/)?.[1] ?? null;
      data = JSON.parse(JSON.stringify(data).replaceAll('"{{TARGET_ID}}"', target ? JSON.stringify(target) : "null"));
    }
    if (req.step === "write" || req.step === "rewrite") {
      const title = req.prompt.match(/^장 제목: (.+)$/m)?.[1]?.trim() ?? "";
      const target = Number(req.prompt.match(/목표 분량: 약 ([\d,]+)자/)?.[1]?.replaceAll(",", "") ?? 0);
      const d = JSON.parse(JSON.stringify(data).replaceAll("{{CHAPTER_TITLE}}", title.replaceAll('"', "'"))) as { body: string };
      if (target > 0) d.body = stretch(d.body, target);
      d.body = withBreaks(d.body, req.prompt);
      data = d;
    }
    if (req.step === "derive") {
      const title = req.prompt.match(/^제목: (.+)$/m)?.[1]?.trim() ?? "";
      data = JSON.parse(JSON.stringify(data).replaceAll("{{SOURCE_TITLE}}", title.replaceAll('"', "'")));
    }
    if (req.step === "detail") {
      const ids = [...(req.prompt.split("등장 인물:")[1] ?? "").matchAll(/^- \[ID ([\w-]+)\]/gm)].map((m) => m[1]);
      let s = JSON.stringify(data);
      for (const [i, key] of ["{{CAST_1}}", "{{CAST_2}}"].entries()) s = ids[i] ? s.replaceAll(`"${key}"`, JSON.stringify(ids[i])) : s.replaceAll(`["${key}"]`, "[]").replaceAll(`,"${key}"`, "").replaceAll(`"${key}",`, "").replaceAll(`"${key}"`, "null");
      data = JSON.parse(s);
    }
    return { data, model: req.model || "mock-1", usage: { inputTokens: Math.ceil(req.prompt.length / 2), outputTokens: 200 } };
  },
  async healthCheck() {
    return { ok: true, detail: "테스트용 · 항상 사용 가능" };
  },
};
