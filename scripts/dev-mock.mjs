// 네트워크 없이 둘러보기: 모든 AI 호출을 mock 으로, DB 는 data/mock.db
import { spawn } from "node:child_process";
import path from "node:path";

const env = { ...process.env, STORYBOARD_FORCE_PROVIDER: "mock", STORYBOARD_DB_PATH: process.env.STORYBOARD_DB_PATH || path.join("data", "mock.db") };
const child = spawn(process.execPath, [path.join("node_modules", "next", "dist", "bin", "next"), "dev", ...process.argv.slice(2)], { env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
