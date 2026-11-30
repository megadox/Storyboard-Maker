// dev-mock 의 빌드판: `next dev` 가 이미 떠 있을 때(같은 폴더 두 번째 dev 불가) 빌드 산출물로 mock 둘러보기.
// npm run build 선행. 모든 AI 호출을 mock 으로, DB 는 data/mock.db
import { spawn } from "node:child_process";
import path from "node:path";

const env = { ...process.env, STORYBOARD_FORCE_PROVIDER: "mock", STORYBOARD_DB_PATH: process.env.STORYBOARD_DB_PATH || path.join("data", "mock.db") };
const child = spawn(process.execPath, [path.join("node_modules", "next", "dist", "bin", "next"), "start", ...process.argv.slice(2)], { env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
