"use client";
import { ROLE_COLOR, ROLE_LABEL, STEP_LABEL } from "@/lib/labels";
import type { Role } from "@/lib/types";
import { ANALYZE_STEPS } from "@/lib/types";
import type { RunState } from "./useRun";

function countText(step: string, c?: Record<string, number>) {
  if (!c) return "";
  if (step === "preprocess") return `${c.chunks}개 청크`;
  if (step === "extract") return `인물 ${c.characters}, 사건 ${c.events}`;
  if (step === "relate") return `관계 ${c.relationships}`;
  if (step === "structure") return `구조안 ${c.candidates}`;
  if (step === "validate") return c.merged ? `중복 인물 ${c.merged}명 병합` : "이상 없음";
  return "";
}

export function StepIcon({ status }: { status: string }) {
  if (status === "done" || status === "cached")
    return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ok text-[12px] text-white">✓</span>;
  if (status === "running") return <span className="h-6 w-6 shrink-0 animate-spin rounded-full border-[3px] border-accent border-t-accent-soft" aria-label="진행 중" />;
  if (status === "failed") return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-warn-main text-[12px] text-white">!</span>;
  return <span className="h-6 w-6 shrink-0 rounded-full border-2 border-line-strong" />;
}

export function AnalysisProgress({ run, active }: { run: RunState; active: boolean }) {
  const chars = (run.partial.characters as { name: string; role: Role }[] | undefined) ?? [];
  return (
    <aside className="card flex flex-[1_1_320px] flex-col gap-3.5 rounded-[14px]! p-6" aria-live="polite">
      <h2 className="m-0 text-[16px] font-bold">분석 진행</h2>
      <p className="m-0 text-[13px] text-muted">{active ? "단계가 끝날 때마다 결과가 화면에 채워집니다." : "분석을 시작하면 단계별 진행이 여기에 표시됩니다."}</p>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {ANALYZE_STEPS.map((s) => {
          const st = run.steps[s];
          const status = st?.status ?? "pending";
          return (
            <li key={s} className={`flex items-center gap-3 ${status === "pending" ? "text-muted" : ""}`}>
              <StepIcon status={status} />
              <span className={status === "running" ? "font-medium" : ""}>
                {STEP_LABEL[s]}
                {status === "running" ? "…" : ""}
                {st?.detail && status === "running" && <span className="text-[12px] text-muted"> · {st.detail}</span>}
                {(status === "done" || status === "cached") && countText(s, st?.counts) && <span className="text-[12px] text-muted"> · {countText(s, st?.counts)}</span>}
                {status === "cached" && <span className="text-[12px] text-muted"> (캐시)</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {run.error && (
        <div className="rounded-lg border border-warn-line bg-warn-bg p-3 text-[13px] text-warn" role="alert">
          <b className="font-bold">분석 실패</b> {run.error.step ? `(${STEP_LABEL[run.error.step] ?? run.error.step})` : ""}
          <div className="mt-1 break-words whitespace-pre-wrap">{run.error.message}</div>
        </div>
      )}
      {chars.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-3.5">
          <h3 className="m-0 text-[13px] font-medium text-muted">추출된 인물</h3>
          <div className="flex flex-wrap gap-1.5 text-[13px]">
            {chars.map((c) => {
              const col = ROLE_COLOR[c.role] ?? ROLE_COLOR.other;
              const plain = col.soft === "#FFFFFF";
              return (
                <span key={c.name} className="rounded-full px-2.5 py-1" style={{ background: plain ? "#EFEEE9" : col.soft, color: plain ? "#1B1B1F" : col.ink }}>
                  {c.name}
                  {!plain && ` · ${ROLE_LABEL[c.role]}`}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
