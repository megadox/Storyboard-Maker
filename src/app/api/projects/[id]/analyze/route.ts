import { conflictError, handle, json, notFound, optionalBody, HttpError, type Ctx } from "@/server/http";
import { DiscardInput } from "@/server/inputs";
import { getLatestStory, getProject } from "@/server/repo/projects";
import { countManuscripts } from "@/server/repo/manuscripts";
import { startAnalysis } from "@/server/pipeline/analyze";
import { activeRun } from "@/server/pipeline/events";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"id">) => {
  const { id } = await ctx.params;
  if (!getProject(id)) throw notFound("프로젝트");
  const story = getLatestStory(id);
  if (!story || !story.rawText.trim()) throw new HttpError(400, "BAD_REQUEST", "분석할 스토리가 없습니다");
  if (activeRun(id, "write")) throw conflictError("집필 작업이 진행 중입니다. 끝나거나 중단한 뒤 다시 분석하세요.");
  const running = activeRun(id);
  if (running) return json({ runId: running, alreadyRunning: true }, 202);
  // 재분석은 모든 장을 지운다 → 원고가 있으면 명시적 확인 필요 (docs/02 §6.1)
  const { discardManuscripts } = await optionalBody(req, DiscardInput);
  const ms = countManuscripts(id);
  if (ms.chapters > 0 && !discardManuscripts) throw conflictError(`원고가 있는 장 ${ms.chapters}개가 삭제됩니다. 계속하려면 discardManuscripts 를 확인하세요.`);
  return json({ runId: startAnalysis(id) }, 202);
});
