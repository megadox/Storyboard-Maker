"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { diffParagraphs } from "@/lib/diff";
import { DIALOGUE_LABEL, POV_LABEL, PROVIDER_LABEL } from "@/lib/labels";
import type { Manuscript, StyleSettings, WritePlan } from "@/lib/types";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className={`card flex max-h-[90vh] w-full flex-col gap-4 overflow-y-auto p-6 shadow-xl ${wide ? "max-w-[960px]" : "max-w-[520px]"}`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 text-[18px] font-bold">{title}</h2>
          <button type="button" className="btn-ghost" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ───────── 문체 설정 (F17) ─────────
export function StyleDialog({ style, onClose, onSave }: { style: StyleSettings; onClose: () => void; onSave: (s: StyleSettings) => Promise<void> }) {
  const [s, setS] = useState<StyleSettings>(style);
  const [avoid, setAvoid] = useState(style.avoid.join(", "));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="문체 설정" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          try {
            await onSave({ ...s, avoid: avoid.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 30) });
            onClose();
          } catch (e2) {
            setErr((e2 as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="m-0 text-[13px] text-muted">이 프로젝트의 모든 장 집필에 적용됩니다. 바꾸면 이미 쓴 장은 &lsquo;갱신 필요&rsquo;로 표시됩니다.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="st-pov" className="text-[12px] text-muted">
              시점
            </label>
            <select id="st-pov" className="input-sm" value={s.pov} onChange={(e) => setS({ ...s, pov: e.target.value as StyleSettings["pov"] })}>
              {Object.entries(POV_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="st-tense" className="text-[12px] text-muted">
              시제
            </label>
            <select id="st-tense" className="input-sm" value={s.tense} onChange={(e) => setS({ ...s, tense: e.target.value as StyleSettings["tense"] })}>
              <option value="past">과거형</option>
              <option value="present">현재형</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="st-target" className="text-[12px] text-muted">
              장당 목표 글자 수 (1,000~30,000)
            </label>
            <input id="st-target" type="number" min={1000} max={30000} step={500} className="input-sm" value={s.targetCharsPerChapter} onChange={(e) => setS({ ...s, targetCharsPerChapter: Number(e.target.value) })} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="st-dialogue" className="text-[12px] text-muted">
              대사 비중
            </label>
            <select id="st-dialogue" className="input-sm" value={s.dialogueRatio} onChange={(e) => setS({ ...s, dialogueRatio: e.target.value as StyleSettings["dialogueRatio"] })}>
              {Object.entries(DIALOGUE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="st-notes" className="text-[12px] text-muted">
            문체 메모 (1,000자 이내)
          </label>
          <textarea id="st-notes" rows={3} maxLength={1000} className="input-sm resize-y" value={s.styleNotes} onChange={(e) => setS({ ...s, styleNotes: e.target.value })} placeholder="예: 짧은 문장, 감각 묘사 위주. 사투리 없이." />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="st-avoid" className="text-[12px] text-muted">
            쓰지 말 표현 (쉼표로 구분, 최대 30개)
          </label>
          <input id="st-avoid" className="input-sm" value={avoid} onChange={(e) => setAvoid(e.target.value)} placeholder="예: 갑자기, 문득" />
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={s.useSourceAsSample} onChange={(e) => setS({ ...s, useSourceAsSample: e.target.checked })} />
          입력한 원문 앞부분(1,500자)을 문체 예시로 함께 보내기
        </label>
        {err && <p className="m-0 text-[13px] text-warn">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "저장 중…" : "저장"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ───────── 집필 확인 (F19) ─────────
export interface WriteScope {
  /** 없으면 전체 */
  chapterIds?: string[];
  label: string;
  /** 단일 장 다시 쓰기면 true(항상 새 버전) */
  forceOverwrite?: boolean;
}

export function WriteDialog({
  scope,
  loadPlan,
  onClose,
  onStart,
}: {
  scope: WriteScope;
  loadPlan: (overwrite: boolean, chapterIds?: string[]) => Promise<WritePlan>;
  onClose: () => void;
  onStart: (req: { chapterIds?: string[]; overwrite: boolean; instruction: string }) => Promise<void>;
}) {
  const [overwrite, setOverwrite] = useState(!!scope.forceOverwrite);
  const [instruction, setInstruction] = useState("");
  const [plan, setPlan] = useState<WritePlan | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadPlan(overwrite, scope.chapterIds)
      .then((p) => alive && setPlan(p))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [overwrite, scope.chapterIds, loadPlan]);

  const paid = plan && plan.provider !== "mock";
  return (
    <Modal title={`집필 · ${scope.label}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          try {
            await onStart({ chapterIds: scope.chapterIds, overwrite, instruction: instruction.trim() });
            onClose();
          } catch (e2) {
            setErr((e2 as Error).message);
            setBusy(false);
          }
        }}
      >
        {!scope.forceOverwrite && (
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 text-[12px] text-muted">대상</legend>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="radio" name="ow" checked={!overwrite} onChange={() => setOverwrite(false)} /> 원고가 없는 장만 쓰기
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="radio" name="ow" checked={overwrite} onChange={() => setOverwrite(true)} /> 모든 장 새 버전 만들기 (기존 원고는 그대로, 새 버전은 직접 지정)
            </label>
          </fieldset>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="w-instr" className="text-[12px] text-muted">
            지시문 (선택)
          </label>
          <textarea id="w-instr" rows={2} maxLength={1000} className="input-sm resize-y" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="예: 대화를 늘리고 장 끝에 여운을 남겨 줘" />
        </div>
        <div className="rounded-lg bg-panel p-3 text-[13px]">
          {plan ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              <li>
                집필할 장 <b>{plan.chapters}</b>개{plan.skipped ? ` (원고가 있어 건너뜀 ${plan.skipped}개)` : ""}
              </li>
              <li>
                예상 호출 <b>{plan.calls}</b>회 · 예상 분량 약 <b>{plan.estChars.toLocaleString()}</b>자
              </li>
              <li>
                제공자 <b>{PROVIDER_LABEL[plan.provider]}</b>
                {plan.model ? ` · ${plan.model}` : ""}
              </li>
            </ul>
          ) : (
            "계획 계산 중…"
          )}
        </div>
        {paid && (
          <label className="flex items-start gap-2 rounded-lg border border-warn-line bg-warn-bg p-3 text-[13px] text-warn">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5" />
            실제 과금/쿼터가 사용됩니다. 위 호출 수를 확인했습니다.
          </label>
        )}
        {err && <p className="m-0 text-[13px] text-warn">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !plan || plan.chapters === 0 || (!!paid && !agree)}>
            {busy ? "시작 중…" : "집필 시작"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ───────── 버전 비교 (F20) ─────────
export function CompareDialog({ leftId, rightId, onClose, onMakeCurrent }: { leftId: string; rightId: string; onClose: () => void; onMakeCurrent: (id: string) => Promise<void> }) {
  const [pair, setPair] = useState<[Manuscript, Manuscript] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api<{ manuscript: Manuscript }>(`/api/manuscripts/${leftId}`), api<{ manuscript: Manuscript }>(`/api/manuscripts/${rightId}`)])
      .then(([a, b]) => setPair([a.manuscript, b.manuscript]))
      .catch((e) => setErr((e as Error).message));
  }, [leftId, rightId]);
  const parts = pair ? diffParagraphs(pair[0].body, pair[1].body) : [];
  const changed = parts.filter((p) => p.type !== "same").length;
  return (
    <Modal title={pair ? `v${pair[0].version} → v${pair[1].version} 비교` : "버전 비교"} onClose={onClose} wide>
      {err && <p className="text-warn">{err}</p>}
      {pair && (
        <>
          <p className="m-0 text-[13px] text-muted">
            바뀐 문단 {changed}개 · <span className="bg-[#fde8e8] line-through">지워짐</span> · <span className="bg-[#e3f5e8]">추가됨</span> · {pair[0].charCount.toLocaleString()}자 → {pair[1].charCount.toLocaleString()}자
          </p>
          <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto rounded-lg border border-line p-4 text-[14px] leading-7">
            {parts.map((p, i) => (
              <p key={i} className={`m-0 whitespace-pre-wrap rounded px-1 ${p.type === "del" ? "bg-[#fde8e8] text-[#7f1d1d] line-through" : p.type === "add" ? "bg-[#e3f5e8] text-[#14532d]" : "text-muted"}`}>
                {p.text}
              </p>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>
              닫기
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={async () => {
                await onMakeCurrent(pair[1].id);
                onClose();
              }}
            >
              v{pair[1].version}을 현재 원고로
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

// ───────── 구간 다시 쓰기 미리보기 (A19) ─────────
export function RewritePreview({ original, replacement, note, onAdopt, onDiscard }: { original: string; replacement: string; note: string; onAdopt: () => Promise<void>; onDiscard: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="구간 다시 쓰기 결과" onClose={onDiscard} wide>
      {note && <p className="m-0 text-[13px] text-muted">{note}</p>}
      <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
        <section className="flex flex-col gap-1">
          <h3 className="m-0 text-[13px] font-medium text-muted">이전</h3>
          <p className="m-0 max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-lg bg-panel p-3 text-[14px] leading-7">{original}</p>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="m-0 text-[13px] font-medium text-accent-ink">이후</h3>
          <p className="m-0 max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-lg bg-accent-softer p-3 text-[14px] leading-7">{replacement}</p>
        </section>
      </div>
      <p className="m-0 text-[12px] text-muted">채택하지 않아도 결과는 버전 목록에 남습니다.</p>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDiscard}>
          채택 안 함
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onAdopt();
          }}
        >
          채택 (현재 원고로)
        </button>
      </div>
    </Modal>
  );
}
