import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AiError, type GenerateRequest, type LlmProvider } from "../types";
import { buildCliPrompt, runCli, type CliSpec } from "./cli-process";
import { extractJson, toJsonSchema } from "../json";

/** CODEX_CLI_PATH → PATH 의 codex (npm 전역 설치는 Windows 에서 codex.cmd) */
const SPEC: CliSpec = { bin: process.env.CODEX_CLI_PATH || "codex", label: "Codex CLI", installHint: "'npm i -g @openai/codex' 설치 후 'codex login' 으로 로그인하세요." };

export interface CodexEvents {
  /** 마지막 agent_message 본문 */
  text: string | null;
  usage?: { inputTokens: number; outputTokens: number };
  error: string | null;
}

/** `codex exec --json` 의 JSONL 이벤트 스트림을 읽는다. 알 수 없는 줄은 무시. */
export function parseCodexEvents(stdout: string): CodexEvents {
  const out: CodexEvents = { text: null, error: null };
  for (const line of stdout.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    let ev: { type?: string; item?: { type?: string; text?: string }; usage?: { input_tokens?: number; output_tokens?: number }; message?: string; error?: { message?: string } };
    try {
      ev = JSON.parse(t);
    } catch {
      continue;
    }
    if (ev.type === "item.completed" && ev.item?.type === "agent_message" && typeof ev.item.text === "string") out.text = ev.item.text;
    else if (ev.type === "turn.completed" && ev.usage) out.usage = { inputTokens: ev.usage.input_tokens ?? 0, outputTokens: ev.usage.output_tokens ?? 0 };
    else if (ev.type === "turn.failed") out.error = ev.error?.message ?? "turn.failed";
    else if (ev.type === "error") out.error = ev.message ?? "error";
  }
  return out;
}

export const codexCli: LlmProvider = {
  id: "codex-cli",
  async generateStructured(req: GenerateRequest) {
    // 스키마에 선택 필드가 있어 --output-schema(strict) 대신 프롬프트에 첨부한다 (claude-cli 와 같은 방식)
    const prompt = buildCliPrompt(req.system, req.prompt, JSON.stringify(toJsonSchema(req.schema)));
    // 빈 임시 폴더에서 읽기 전용 샌드박스로 실행: 에이전트가 프로젝트 파일을 보거나 고치지 않게 한다
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-codex-"));
    const lastMsg = path.join(dir, "last.txt");
    const args = ["exec","--ignore-user-config", "--json", "--color", "never", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "-C", dir, "-o", lastMsg];
    if (req.model) args.push("-m", req.model);
    args.push("-");
    try {
      const { code, stdout, stderr } = await runCli(SPEC, args, prompt, req.timeoutMs, req.signal, dir);
      const ev = parseCodexEvents(stdout);
      let text = ev.text;
      if (text == null && fs.existsSync(lastMsg)) text = fs.readFileSync(lastMsg, "utf8");
      if (!text?.trim()) {
        const msg = (ev.error || stderr || "").slice(0, 300);
        if (/login|auth|401|unauthori/i.test(msg)) throw new AiError("PROVIDER_UNAVAILABLE", "Codex CLI 로그인이 필요합니다. 터미널에서 'codex login' 을 실행하세요.");
        throw new AiError("PROVIDER_UNAVAILABLE", `Codex CLI 오류(종료 코드 ${code}): ${msg}`);
      }
      let data: unknown;
      try {
        data = extractJson(text);
      } catch (e) {
        throw new AiError("AI_OUTPUT_INVALID", `JSON 파싱 실패: ${(e as Error).message}`);
      }
      return { data, model: req.model || "cli-default", usage: ev.usage };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
  async healthCheck() {
    try {
      const { code, stdout } = await runCli(SPEC, ["--version"], null, 15000);
      if (code === 0) return { ok: true, detail: `설치 확인됨 (${stdout.trim().split(/\s+/).pop()})` };
      return { ok: false, detail: "Codex CLI 실행 실패" };
    } catch {
      return { ok: false, detail: "Codex CLI 미설치 또는 PATH에 없음" };
    }
  },
};
