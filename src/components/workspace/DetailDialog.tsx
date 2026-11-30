"use client";
import { useEffect, useState } from "react";
import { useRun } from "@/components/useRun";
import { FOCUS_LABEL, FOCUS_SHORT } from "@/lib/labels";
import { FOCUSES } from "@/lib/schemas";
import type { DetailChange, DetailPayload, DetailSource, SceneFocus } from "@/lib/types";
import type { Workspace } from "./useWorkspace";

const COUNTS: (number | null)[] = [null, 3, 4, 5, 6];

/** 장 세분화 대화상자 (F32, docs/02 §9.5): 조건 → 진행 → 미리보기(채택·다른 안·무시) */
export function DetailDialog({ ws, chapterId, initialSource = "card", onClose }: { ws: Workspace; chapterId: string; initialSource?: DetailSource; onClose: () => void }) {
  const b = ws.bundle!;
  const no = b.chapters.findIndex((c) => c.id === chapterId) + 1;
  const ch = b.chapters.find((c) => c.id === chapterId);
  const existing = b.scenes.filter((s) => s.chapterId === chapterId).length;
  const nameOf = new Map(b.characters.map((c) => [c.id, c.name]));

  const [focus, setFocus] = useState<SceneFocus[]>(["psychology", "setting", "narrative"]);
  const [count, setCount] = useState<number | null>(null);
  const [change, setChange] = useState<DetailChange>("minimal");
  const [instruction, setInstruction] = useState("");
  const hasMs = !!ch?.currentManuscriptId;
  const [source, setSource] = useState<DetailSource>(initialSource === "manuscript" && hasMs ? "manuscript" : "card");
  const [runId, setRunId] = useState<string | null>(null);
  const [suggestionId, setSuggestionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useRun(runId, (d) => {
    setRunId(null);
    if (typeof d.suggestionId === "string") setSuggestionId(d.suggestionId);
    void ws.reload();
  });
  useEffect(() => {
    if (run.error) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 실패한 실행 정리
      setError(run.error.message);
      setRunId(null);
    }
  }, [run.error]);

  const sg = suggestionId ? b.suggestions.find((s) => s.id === suggestionId && s.status === "pending") : null;
  const payload = sg ? (sg.payload as unknown as DetailPayload) : null;
  const running = !!runId;
  const step = payload ? 2 : 1;

  if (!ch) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!focus.length) return setError("보강할 요소를 하나 이상 고르세요");
    setBusy(true);
    setError(null);
    try {
      const r = await ws.actions.detail(chapterId, { focus, sceneCount: count, change, instruction: instruction.trim(), source });
      setRunId(r.runId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function act(a: "adopt" | "dismiss" | "retry") {
    if (!sg) return;
    setBusy(true);
    setError(null);
    const r = await ws.actions.suggestion(sg.id, a);
    setBusy(false);
    if (a === "retry") {
      if (r?.runId) {
        setSuggestionId(null);
        setRunId(r.runId);
      }
      return;
    }
    onClose();
  }

  const diff = (label: string, before: string | number, after: string | number) =>
    before === after ? null : (
      <span key={label}>
        {label} <del className="text-faint">{before || "-"}</del> → <b className="font-medium text-accent-ink">{after || "-"}</b>
      </span>
    );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-labelledby="detail-title" onKeyDown={(e) => e.key === "Escape" && !running && onClose()}>
      <div className="card flex max-h-[90vh] w-full max-w-[680px] flex-col gap-4 overflow-y-auto p-6 shadow-xl">
        <div>
          <h2 id="detail-title" className="m-0 text-[18px] font-bold">
            {source === "manuscript" ? "원고에서 씬 나누기" : "이 장을 더 디테일하게 구성"}
          </h2>
          <p className="m-0 mt-1 text-[13px] text-muted">
            {no}장 「{ch.title}」을(를) {source === "manuscript" ? "이미 쓴 원고의 흐름대로" : ""} 씬으로 나눕니다. 같은 작품 안에 남고, 장의 구조는 그대로 둡니다.
          </p>
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          <span className="h-1 flex-1 rounded-full bg-accent" />
          <span className={`h-1 flex-1 rounded-full ${step === 2 ? "bg-accent" : "bg-chip"}`} />
        </div>

        {step === 1 && (
          <form className="flex flex-col gap-4" onSubmit={submit}>
            <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={running}>
              <legend className="mb-1.5 font-medium">나누는 기준</legend>
              <div className="flex flex-wrap gap-1.5">
                {(["card", "manuscript"] as const).map((v) => (
                  <label key={v} className={`flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1 text-[13px] ${v === "manuscript" && !hasMs ? "opacity-50" : ""}`}>
                    <input type="radio" name="detail-source" className="accent-accent" checked={source === v} disabled={v === "manuscript" && !hasMs} onChange={() => setSource(v)} />
                    {v === "card" ? "장 카드(요약)로 구성" : "원고에서 장면 나누기"}
                  </label>
                ))}
              </div>
              <span className="text-[12px] text-muted">{source === "manuscript" ? "현재 원고 본문을 장소·시간·시점이 바뀌는 곳에서 나눕니다. 원고에 없는 사건은 만들지 않습니다." : hasMs ? "장 요약을 바탕으로 씬을 새로 구성합니다." : "이 장에는 아직 원고가 없어 장 카드로만 구성할 수 있습니다."}</span>
            </fieldset>
            <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={running}>
              <legend className="mb-1.5 font-medium">보강할 요소</legend>
              <div className="flex flex-wrap gap-1.5">
                {FOCUSES.map((f) => (
                  <label key={f} className="flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1 text-[13px]">
                    <input type="checkbox" className="accent-accent" checked={focus.includes(f)} onChange={(e) => setFocus((x) => (e.target.checked ? [...x, f] : x.filter((y) => y !== f)))} />
                    {FOCUS_LABEL[f]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={running}>
                <legend className="mb-1.5 font-medium">씬 수</legend>
                <div className="flex flex-wrap gap-1.5">
                  {COUNTS.map((n) => (
                    <label key={n ?? "auto"} className="flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1 text-[13px]">
                      <input type="radio" name="detail-count" className="accent-accent" checked={count === n} onChange={() => setCount(n)} />
                      {n ?? "AI가 정함"}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={running}>
                <legend className="mb-1.5 font-medium">구조 변경 허용</legend>
                <div className="flex flex-wrap gap-1.5">
                  {(["minimal", "some"] as const).map((c) => (
                    <label key={c} className="flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1 text-[13px]">
                      <input type="radio" name="detail-change" className="accent-accent" checked={change === c} onChange={() => setChange(c)} />
                      {c === "minimal" ? "최소" : "약간"}
                    </label>
                  ))}
                </div>
                <span className="text-[12px] text-muted">{change === "minimal" ? "비트·목적 유지, 긴장도 ±1까지" : "비트·목적을 조금 다듬고, 긴장도 ±2까지"}</span>
              </fieldset>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="font-medium">그대로 두는 것</span>
              <div className="grid gap-2 text-[13px] sm:grid-cols-3">
                <div className="rounded-lg border border-line px-3 py-2">🔒 장 제목·요약</div>
                <div className="rounded-lg border border-line px-3 py-2">🔒 {change === "minimal" ? `비트 · ${ch.beat || "-"}` : "막·시점"}</div>
                <div className="rounded-lg border border-line px-3 py-2">🔒 등장 인물 {ch.characterIds.length}명</div>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="detail-instr" className="font-medium">
                지시문 (선택)
              </label>
              <textarea id="detail-instr" rows={2} maxLength={1000} className="input resize-y" value={instruction} onChange={(e) => setInstruction(e.target.value)} disabled={running} placeholder="예: 주인공의 두려움을 장소의 소리로 드러내 주세요" />
            </div>
            {existing > 0 && (
              <p className="m-0 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-[13px] text-warn">채택하면 이 장의 기존 씬 {existing}개를 대체합니다.</p>
            )}
            {error && (
              <p role="alert" className="m-0 text-[13px] text-warn">
                {error}
              </p>
            )}
            {running && (
              <p role="status" className="m-0 text-[13px] text-muted">
                AI가 씬을 구성하는 중… {run.steps.detail?.detail ?? ""}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={onClose} disabled={running}>
                취소
              </button>
              <button type="submit" className="btn-primary" disabled={busy || running}>
                {running ? "구성하는 중…" : "씬 제안 받기"}
              </button>
            </div>
          </form>
        )}

        {step === 2 && payload && sg && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-[13px] text-muted">AI 제안 · 채택하기 전에는 작품에 반영되지 않습니다.</p>
            <p className="m-0 text-[13px]">{sg.rationale}</p>
            {(() => {
              const d = [diff("비트", payload.before.beat, payload.chapter.beat), diff("목적", payload.before.purpose, payload.chapter.purpose), diff("긴장도", payload.before.tension, payload.chapter.tension)].filter(Boolean);
              return (
                <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-panel px-3 py-2 text-[12px]">
                  <span className="text-muted">장 변화</span>
                  {d.length ? d : <span>없음</span>}
                </div>
              );
            })()}
            <ol className="m-0 flex list-none flex-col gap-2 p-0">
              {payload.scenes.map((s, i) => (
                <li key={i} className="rounded-[10px] border-2 border-dashed border-accent-mid bg-accent-softer px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                    {no}장 · 씬 {i + 1}
                    {s.focus.map((f) => (
                      <span key={f} className="chip text-[11px]!">
                        {FOCUS_SHORT[f]}
                      </span>
                    ))}
                    <span className="ml-auto">긴장도 {s.tension}</span>
                  </div>
                  <b className="font-medium">{s.title}</b>
                  {s.summary && <p className="m-0 text-[13px]">{s.summary}</p>}
                  <dl className="m-0 mt-1 grid gap-0.5 text-[12px] text-muted">
                    {s.psychology && <div>심리 · {s.psychology}</div>}
                    {s.setting && <div>주변 · {s.setting}</div>}
                    {s.narrative && <div>서사 · {s.narrative}</div>}
                    {s.characterIds.length > 0 && <div>등장 · {s.characterIds.map((id) => nameOf.get(id)).filter(Boolean).join(", ")}</div>}
                  </dl>
                </li>
              ))}
            </ol>
            {payload.replaces > 0 && <p className="m-0 text-[12px] text-warn">기존 씬 {payload.replaces}개를 대체합니다.</p>}
            {error && (
              <p role="alert" className="m-0 text-[13px] text-warn">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost mr-auto" disabled={busy} onClick={() => setSuggestionId(null)}>
                ← 조건 수정
              </button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => act("dismiss")}>
                무시
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => act("retry")}>
                다른 안
              </button>
              <button type="button" className="btn-primary" disabled={busy} onClick={() => act("adopt")}>
                채택
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
