import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDb } from "@/server/db";

/** 테스트마다 격리된 DB·env 파일 (docs/04 §1). */
export function useTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storyboard-test-"));
  closeDb();
  process.env.STORYBOARD_DB_PATH = path.join(dir, "test.db");
  process.env.STORYBOARD_ENV_FILE = path.join(dir, ".env.local");
  process.env.STORYBOARD_FORCE_PROVIDER = "mock";
  return {
    dir,
    cleanup() {
      closeDb();
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* Windows 파일 잠금 무시 */
      }
    },
  };
}

export async function waitForRun(runId: string, timeoutMs = 10000) {
  const { getRun } = await import("@/server/pipeline/events");
  const start = Date.now();
  for (;;) {
    const r = getRun(runId);
    if (r?.finished) return r.history;
    if (Date.now() - start > timeoutMs) throw new Error("run timeout");
    await new Promise((res) => setTimeout(res, 10));
  }
}
