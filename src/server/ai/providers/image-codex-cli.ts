import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AiError, type ImageProvider } from "../types";
import { runCli, type CliSpec } from "./cli-process";
import { parseCodexEvents } from "./codex-cli";
import { pngSize } from "./png";

const SPEC: CliSpec = { bin: process.env.CODEX_CLI_PATH || "codex", label: "Codex CLI", installHint: "'npm i -g @openai/codex' 설치 후 'codex login' 으로 로그인하세요." };
const OUT = "image.png";

/** `thread.started` 의 thread_id (generated_images 폴더 이름) */
export function parseThreadId(stdout: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.includes("thread.started")) continue;
    try {
      const ev = JSON.parse(line.trim()) as { type?: string; thread_id?: string };
      if (ev.type === "thread.started" && typeof ev.thread_id === "string") return ev.thread_id;
    } catch {
      /* 무시 */
    }
  }
  return null;
}

export function codexImagePrompt(prompt: string, aspect: string, refCount = 0): string {
  return [
    "Use your built-in image generation tool to create exactly ONE image for the description below.",
    ...(refCount
      ? [
          `Attached ${refCount === 1 ? "image ref-1.png is a CHARACTER REFERENCE" : `images ref-1.png … ref-${refCount}.png are CHARACTER REFERENCES`} from earlier scenes of the same novel. Draw those characters as the SAME people (identical face, eyes, hair color and hairstyle, body build, art style). Do NOT copy the reference's camera angle, facial expression, outfit, pose, accessories, background or lighting — follow the description below for those.`,
        ]
      : []),
    `Aspect ratio: ${aspect}.`,
    "Never render any text, numbers or digits in the image, including on screens, displays and gauges.",
    `Save the generated image as a PNG file named ${OUT} in the current working directory. Do not create or modify any other files.`,
    "Do not ask questions. When finished, reply with only: DONE",
    "",
    "## Image description",
    prompt,
  ].join("\n");
}

/** CLI 가 cwd 에 저장하지 못했을 때: $CODEX_HOME/generated_images/<thread>/ 의 가장 최근 PNG */
export function findGeneratedImage(threadId: string | null, home = process.env.CODEX_HOME || path.join(os.homedir(), ".codex")): string | null {
  if (!threadId || !/^[\w-]+$/.test(threadId)) return null;
  const dir = path.join(/*turbopackIgnore: true*/ home, "generated_images", threadId);
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return null;
  const files = fs
    .readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((f) => /\.png$/i.test(f))
    .map((f) => path.join(dir, f))
    .sort((a, b) => fs.statSync(/*turbopackIgnore: true*/ b).mtimeMs - fs.statSync(/*turbopackIgnore: true*/ a).mtimeMs);
  return files[0] ?? null;
}

export const codexImageProvider: ImageProvider = {
  id: "codex-cli",
  async generateImage(req) {
    // 빈 임시 폴더 + workspace-write: 에이전트가 쓸 수 있는 곳은 이 폴더뿐이다.
    // 사용자 config 는 읽지 않는다(구독 계정에서 안 되는 모델·MCP 인증 오류를 피한다)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-codex-img-"));
    // 참조 이미지는 임시 폴더에 ref-N.png 로 복사해 첨부한다(프롬프트가 이 이름으로 가리킨다).
    // -i 는 값을 여러 개 받으므로 다른 옵션 앞에 두어 뒤의 "-"(stdin)를 삼키지 않게 한다
    const args = ["exec"];
    (req.references ?? []).forEach((src, i) => {
      const name = `ref-${i + 1}.png`;
      fs.copyFileSync(/*turbopackIgnore: true*/ src, path.join(dir, name));
      args.push("-i", name);
    });
    args.push("--ignore-user-config", "--json", "--color", "never", "--skip-git-repo-check", "--sandbox", "workspace-write", "-C", dir);
    if (req.model) args.push("-m", req.model);
    args.push("-");
    try {
      const { code, stdout, stderr } = await runCli(SPEC, args, codexImagePrompt(req.prompt, req.aspect, req.references?.length ?? 0), req.timeoutMs, req.signal, dir);
      const ev = parseCodexEvents(stdout);
      const local = path.join(dir, OUT);
      const file = fs.existsSync(/*turbopackIgnore: true*/ local) ? local : findGeneratedImage(parseThreadId(stdout));
      if (!file) {
        const msg = (ev.error || stderr || "").slice(0, 300);
        if (/login|auth|401|unauthori/i.test(ev.error ?? "")) throw new AiError("PROVIDER_UNAVAILABLE", "Codex CLI 로그인이 필요합니다. 터미널에서 'codex login' 을 실행하세요.");
        throw new AiError("PROVIDER_UNAVAILABLE", `Codex CLI 가 이미지를 만들지 못했습니다(종료 코드 ${code})${msg ? `: ${msg}` : ""}`);
      }
      const bytes = fs.readFileSync(/*turbopackIgnore: true*/ file);
      const size = pngSize(bytes);
      if (!size) throw new AiError("AI_OUTPUT_INVALID", "Codex CLI 가 만든 파일이 PNG 가 아닙니다");
      return { bytes, ...size, model: req.model || "codex-default" };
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
