import type { Ctx } from "@/server/http";
import { getRun, subscribe, type RunEvent } from "@/server/pipeline/events";
import { listRunJobs } from "@/server/repo/jobs";

export const dynamic = "force-dynamic";

/** SSE: 진행 이벤트. 연결 시 이전 이벤트를 재전송한다 (docs/02 §3). */
export async function GET(req: Request, ctx: Ctx<"jobId">) {
  const { jobId } = await ctx.params;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let unsub: (() => void) | null = null;
      const keepAlive = setInterval(() => {
        if (!closed) controller.enqueue(enc.encode(": ping\n\n"));
      }, 15000);
      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepAlive);
        unsub?.();
        try {
          controller.close();
        } catch {
          /* 이미 닫힘 */
        }
      };
      const send = (ev: RunEvent) => {
        if (closed) return;
        controller.enqueue(enc.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`));
        if (ev.type === "done" || ev.type === "error") close();
      };
      req.signal.addEventListener("abort", close);
      if (!getRun(jobId)) {
        // 서버 재시작 등으로 메모리에 없는 run: DB 기록으로 판정
        const jobs = listRunJobs(jobId);
        const failed = jobs.find((j) => j.status === "failed");
        if (!jobs.length) send({ type: "error", data: { code: "NOT_FOUND", message: "작업을 찾을 수 없습니다" } });
        else if (failed) send({ type: "error", data: { code: "INTERNAL", message: failed.error ?? "실패", step: failed.step } });
        else send({ type: "error", data: { code: "INTERRUPTED", message: "작업이 중단되었습니다. 다시 실행하세요." } });
        return;
      }
      unsub = subscribe(jobId, send);
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
