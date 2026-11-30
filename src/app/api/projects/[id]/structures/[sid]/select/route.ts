import { conflictError, handle, json, notFound, optionalBody, type Ctx } from "@/server/http";
import { DiscardInput } from "@/server/inputs";
import { selectStructure } from "@/server/repo/entities";
import { countManuscripts } from "@/server/repo/manuscripts";
import { activeRun } from "@/server/pipeline/events";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, ctx: Ctx<"id" | "sid">) => {
  const { id, sid } = await ctx.params;
  if (activeRun(id, "write")) throw conflictError("집필 작업이 진행 중입니다. 끝나거나 중단한 뒤 구조를 바꾸세요.");
  // 구조 선택은 기존 장을 모두 지운다 → 원고가 있으면 명시적 확인 필요 (docs/02 §6.1)
  const { discardManuscripts } = await optionalBody(req, DiscardInput);
  const ms = countManuscripts(id);
  if (ms.chapters > 0 && !discardManuscripts) throw conflictError(`원고가 있는 장 ${ms.chapters}개가 삭제됩니다. 계속하려면 discardManuscripts 를 확인하세요.`);
  const chapters = selectStructure(id, sid);
  if (!chapters) throw notFound("구조안");
  return json({ chapters });
});
