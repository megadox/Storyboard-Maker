import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AiError, type GenerateRequest, type LlmProvider } from "../types";
import { buildCliPrompt, isWin, runCli, type CliSpec } from "./cli-process";
import { extractJson, toJsonSchema } from "../json";

/** CLAUDE_CLI_PATH → 네이티브 설치 기본 위치(~/.local/bin) → PATH 의 claude.
 *  설치 직후에는 이미 떠 있는 프로세스의 PATH 에 새 경로가 없을 수 있다. */
function resolveBin(): string {
  if (process.env.CLAUDE_CLI_PATH) return process.env.CLAUDE_CLI_PATH;
  const local = path.join(/*turbopackIgnore: true*/ os.homedir(), ".local", "bin", isWin ? "claude.exe" : "claude");
  return fs.existsSync(/*turbopackIgnore: true*/ local) ? local : "claude";
}
const SPEC: CliSpec = { bin: resolveBin(), label: "Claude CLI", installHint: "설치 후 'claude' 로 로그인하세요." };
const run = (args: string[], input: string | null, timeoutMs: number, signal?: AbortSignal) => runCli(SPEC, args, input, timeoutMs, signal);

export const claudeCli: LlmProvider = {
  id: "claude-cli",
  async generateStructured(req: GenerateRequest) {
    const schema = JSON.stringify(toJsonSchema(req.schema));
    const prompt = buildCliPrompt(req.system, req.prompt, schema);
    const args = ["-p", "--output-format", "json"];
    if (req.model) args.push("--model", req.model);
    const { code, stdout, stderr } = await run(args, prompt, req.timeoutMs, req.signal);
    if (code !== 0 && !stdout.trim()) {
      const msg = (stderr || "").slice(0, 300);
      if (/login|auth|log in/i.test(msg)) throw new AiError("PROVIDER_UNAVAILABLE", "Claude CLI 로그인이 필요합니다. 터미널에서 'claude' 를 실행해 로그인하세요.");
      throw new AiError("PROVIDER_UNAVAILABLE", `Claude CLI 오류(종료 코드 ${code}): ${msg}`);
    }
    let envelope: { result?: string; is_error?: boolean; usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number }; model?: string };
    try {
      envelope = JSON.parse(stdout);
    } catch {
      envelope = { result: stdout };
    }
    if (envelope.is_error) throw new AiError("PROVIDER_UNAVAILABLE", `Claude CLI 오류: ${String(envelope.result ?? "").slice(0, 300)}`);
    let data: unknown;
    try {
      data = extractJson(String(envelope.result ?? ""));
    } catch (e) {
      throw new AiError("AI_OUTPUT_INVALID", `JSON 파싱 실패: ${(e as Error).message}`);
    }
    return {
      data,
      model: req.model || "cli-default",
      // CLI 는 프롬프트 캐시를 쓰므로 input_tokens 에는 캐시 미적용분만 담긴다. 캐시 생성·읽기분을 합쳐 실제 입력량으로 기록.
      usage: envelope.usage
        ? {
            inputTokens: (envelope.usage.input_tokens ?? 0) + (envelope.usage.cache_creation_input_tokens ?? 0) + (envelope.usage.cache_read_input_tokens ?? 0),
            outputTokens: envelope.usage.output_tokens ?? 0,
          }
        : undefined,
    };
  },
  async healthCheck() {
    try {
      const { code, stdout } = await run(["--version"], null, 15000);
      if (code === 0) return { ok: true, detail: `설치 확인됨 (${stdout.trim().split(/\s+/)[0]})` };
      return { ok: false, detail: "Claude CLI 실행 실패" };
    } catch {
      return { ok: false, detail: "Claude CLI 미설치 또는 PATH에 없음" };
    }
  },
};
