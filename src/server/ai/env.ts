import fs from "node:fs";
import path from "node:path";

/** API 키는 .env.local 에만 저장한다 (docs/02 F15). 원문은 절대 응답으로 돌려주지 않는다. */
export const KEY_ENV = {
  "claude-api": "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
} as const;
export type KeyedProvider = keyof typeof KEY_ENV;

function envFile() {
  return process.env.STORYBOARD_ENV_FILE || path.join(/*turbopackIgnore: true*/ process.cwd(), ".env.local");
}

export function readEnvFile(): Record<string, string> {
  const f = envFile();
  if (!fs.existsSync(/*turbopackIgnore: true*/ f)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(/*turbopackIgnore: true*/ f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

export function getKey(p: KeyedProvider): string {
  return process.env[KEY_ENV[p]] || readEnvFile()[KEY_ENV[p]] || "";
}

export function setKey(p: KeyedProvider, value: string) {
  const name = KEY_ENV[p];
  const f = envFile();
  const lines = fs.existsSync(/*turbopackIgnore: true*/ f) ? fs.readFileSync(/*turbopackIgnore: true*/ f, "utf8").split(/\r?\n/) : [];
  const idx = lines.findIndex((l) => l.trim().startsWith(`${name}=`));
  const entry = `${name}=${value}`;
  if (value) {
    if (idx >= 0) lines[idx] = entry;
    else lines.push(entry);
  } else if (idx >= 0) lines.splice(idx, 1);
  fs.writeFileSync(/*turbopackIgnore: true*/ f, lines.filter((l, i, a) => !(l === "" && i === a.length - 1)).join("\n") + "\n", "utf8");
  if (value) process.env[name] = value;
  else delete process.env[name];
}

export function maskKey(v: string) {
  if (!v) return "";
  return v.length <= 8 ? "••••" : `${v.slice(0, 4)}…${v.slice(-4)}`;
}
