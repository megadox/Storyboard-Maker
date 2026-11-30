import { spawn } from "node:child_process";
import { AiError, cancelledError } from "../types";

export const isWin = process.platform === "win32";

export interface CliSpec {
  /** 실행 파일 경로 또는 이름 */
  bin: string;
  /** 오류 메시지에 쓰는 이름 (예: "Claude CLI") */
  label: string;
  /** 찾지 못했을 때 안내 */
  installHint: string;
}

/** Windows 에서 PATH 의 CLI 는 .cmd 일 수 있어 shell 이 필요하다. 절대 경로 .exe 는 직접 실행. */
const needsShell = (bin: string) => isWin && !/\.exe$/i.test(bin);

/** CLI 를 하위 프로세스로 실행. 프롬프트는 stdin 으로 넘긴다(명령줄에 원고를 싣지 않는다). */
export function runCli(spec: CliSpec, args: string[], input: string | null, timeoutMs: number, signal?: AbortSignal, cwd?: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelledError());
      return;
    }
    let child;
    try {
      const shell = needsShell(spec.bin);
      // shell 모드에서는 인자가 그대로 이어 붙으므로 공백 있는 인자(임시 폴더 경로 등)는 따옴표로 감싼다
      const argv = shell ? args.map((x) => (/\s/.test(x) ? `"${x}"` : x)) : args;
      child = spawn(/*turbopackIgnore: true*/ spec.bin, argv, { shell, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], cwd });
    } catch (e) {
      reject(new AiError("PROVIDER_UNAVAILABLE", `${spec.label} 실행 실패: ${(e as Error).message}`));
      return;
    }
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new AiError("TIMEOUT", `${spec.label}가 ${Math.round(timeoutMs / 1000)}초 안에 끝나지 않았습니다`));
    }, timeoutMs);
    // 취소: 자식 프로세스를 끝낸다 (docs/02 §6.4)
    const onAbort = () => {
      clearTimeout(timer);
      child.kill();
      reject(cancelledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new AiError("PROVIDER_UNAVAILABLE", `${spec.label}를 찾을 수 없습니다(${e.message}). ${spec.installHint}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr });
    });
    if (input != null) child.stdin.end(input, "utf8");
    else child.stdin.end();
  });
}

/** CLI 제공자 공통 프롬프트: 시스템 + 본문 + JSON Schema 첨부 + "JSON만 출력" 지시 (docs/02 §2.2) */
export function buildCliPrompt(system: string, prompt: string, schemaJson: string): string {
  return [system, "", prompt, "", "## 출력 형식", "아래 JSON Schema를 정확히 따르는 JSON 객체 하나만 출력하세요. 설명, 마크다운, 코드펜스 없이 JSON만 출력합니다.", schemaJson].join("\n");
}
