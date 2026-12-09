"use client";
import { useState } from "react";
import { post } from "@/lib/api";
import { FOCUS_SHORT, REL_LABEL, ROLE_LABEL } from "@/lib/labels";
import { REL_TYPES, ROLES } from "@/lib/schemas";
import type { Chapter, Character, DetailPayload, DetailSource, ImageMode, Relationship, Scene, Suggestion } from "@/lib/types";
import type { Selection, Workspace } from "./useWorkspace";
import { SceneImages } from "./SceneImages";
import { CharacterReference } from "./CharacterReference";

const Sparkle = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2F55D4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
  </svg>
);

/** blur 시 저장하는 텍스트 필드 */
function Field({ label, value, onSave, multiline, id }: { label: string; value: string; onSave: (v: string) => void; multiline?: boolean; id: string }) {
  const [v, setV] = useState(value);
  const save = () => v !== value && onSave(v);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[12px] text-muted">
        {label}
      </label>
      {multiline ? (
        <textarea id={id} className="input-sm resize-y" rows={3} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} />
      ) : (
        <input id={id} className="input-sm" value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      )}
    </div>
  );
}

/** 외형 시트: 직접 쓰거나 AI 가 이름·역할·설명으로 작성 (docs/02 §10.6b) */
function AppearanceField({ c, ws, onSave }: { c: Character; ws: Workspace; onSave: (v: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const write = async () => {
    if (c.appearance.trim() && !confirm("지금 외형 설명을 AI가 새로 쓴 것으로 바꿀까요?")) return;
    setBusy(true);
    setError("");
    try {
      await post(`/api/characters/${c.id}/appearance`);
      await ws.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <Field key={c.appearance} id="c-look" label="외형(이미지용 · 나이대·머리·눈·대표 의상, 영문 권장)" value={c.appearance} onSave={onSave} multiline />
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-faint">비워 두면 초상을 만들 때 자동으로 씁니다.</span>
        <button type="button" className="btn ml-auto px-2.5! py-1! text-[12px]" disabled={busy} onClick={write}>
          {busy ? "쓰는 중…" : c.appearance.trim() ? "AI로 다시 쓰기" : "AI로 외형 쓰기"}
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-[12px] text-warn">
          {error}
        </p>
      )}
    </div>
  );
}

function CharacterDetail({ c, ws, onRegenerate, onDeleted }: { c: Character; ws: Workspace; onRegenerate: () => void; onDeleted: () => void }) {
  const u = (p: Partial<Character>) => ws.actions.updateCharacter(c.id, p);
  const appears = ws.bundle!.chapters.map((ch, i) => (ch.characterIds.includes(c.id) || ch.povCharacterId === c.id ? i + 1 : 0)).filter(Boolean);
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <input type="color" aria-label="인물 색상" value={c.color} onChange={(e) => u({ color: e.target.value })} className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0" />
        <h2 className="m-0 flex-1 text-[16px] font-bold">{c.name}</h2>
        {c.origin === "ai" && <span className="chip text-[11px]! text-muted">AI 추출</span>}
      </div>
      <Field id="c-name" label="이름" value={c.name} onSave={(v) => v.trim() && u({ name: v.trim() })} />
      <div className="flex flex-col gap-1">
        <label htmlFor="c-role" className="text-[12px] text-muted">
          역할
        </label>
        <select id="c-role" className="input-sm" value={c.role} onChange={(e) => u({ role: e.target.value as Character["role"] })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </div>
      <Field id="c-goal" label="목표" value={c.goal} onSave={(v) => u({ goal: v })} />
      <Field id="c-flaw" label="결핍" value={c.flaw} onSave={(v) => u({ flaw: v })} />
      <Field id="c-arc" label="아크" value={c.arc} onSave={(v) => u({ arc: v })} />
      <Field id="c-desc" label="설명" value={c.description} onSave={(v) => u({ description: v })} multiline />
      <AppearanceField c={c} ws={ws} onSave={(v) => u({ appearance: v.slice(0, 600) })} />
      <CharacterReference c={c} onChange={() => void ws.reload()} />
      {c.aliases.length > 0 && <div className="text-[12px] text-muted">별칭: {c.aliases.join(", ")}</div>}
      <div className="text-[12px] text-muted">등장: {appears.length ? `${appears.join(", ")}장` : "없음"}</div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={onRegenerate}>
          <Sparkle /> AI에게 다시 묻기
        </button>
        <button
          type="button"
          className="btn-ghost text-warn!"
          onClick={async () => {
            if (confirm(`${c.name}을(를) 삭제할까요? 연결된 관계도 함께 삭제됩니다.`)) {
              await ws.actions.deleteCharacter(c.id);
              onDeleted();
            }
          }}
        >
          삭제
        </button>
      </div>
    </section>
  );
}

function RelationshipDetail({ r, ws, onDeleted }: { r: Relationship; ws: Workspace; onDeleted: () => void }) {
  const b = ws.bundle!;
  const name = (id: string) => b.characters.find((c) => c.id === id)?.name ?? "?";
  const u = (p: Partial<Relationship>) => ws.actions.updateRelationship(r.id, p);
  const n = b.chapters.length;
  const chapterOpts = Array.from({ length: Math.max(n, r.validFrom ?? 0, r.validTo ?? 0) }, (_, i) => i + 1);
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="m-0 text-[16px] font-bold">
        {name(r.sourceId)} {r.direction === "one" ? "→" : "↔"} {name(r.targetId)}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="r-type" className="text-[12px] text-muted">
            유형
          </label>
          <select id="r-type" className="input-sm" value={r.type} onChange={(e) => u({ type: e.target.value as Relationship["type"] })}>
            {REL_TYPES.map((t) => (
              <option key={t} value={t}>
                {REL_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="r-dir" className="text-[12px] text-muted">
            방향
          </label>
          <select id="r-dir" className="input-sm" value={r.direction} onChange={(e) => u({ direction: e.target.value as "one" | "both" })}>
            <option value="both">양방향</option>
            <option value="one">한쪽 방향</option>
          </select>
        </div>
      </div>
      <Field id="r-label" label="라벨" value={r.label} onSave={(v) => u({ label: v })} />
      <div className="flex flex-col gap-1">
        <label htmlFor="r-str" className="text-[12px] text-muted">
          강도 {r.strength}
        </label>
        <input id="r-str" type="range" min={1} max={5} value={r.strength} onChange={(e) => u({ strength: Number(e.target.value) })} className="accent-accent" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(["validFrom", "validTo"] as const).map((k) => (
          <div key={k} className="flex flex-col gap-1">
            <label htmlFor={`r-${k}`} className="text-[12px] text-muted">
              {k === "validFrom" ? "시작 장" : "끝 장"}
            </label>
            <select id={`r-${k}`} className="input-sm" value={r[k] ?? ""} onChange={(e) => u({ [k]: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{k === "validFrom" ? "처음부터" : "끝까지"}</option>
              {chapterOpts.map((i) => (
                <option key={i} value={i}>
                  {i}장
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={r.hidden} onChange={(e) => u({ hidden: e.target.checked })} className="accent-accent" />
        숨겨진 관계(시작 장에 드러남)
      </label>
      <Field id="r-note" label="메모" value={r.note} onSave={(v) => u({ note: v })} multiline />
      {r.evidence && <p className="m-0 text-[12px] text-muted">근거: “{r.evidence}”</p>}
      <div>
        <button
          type="button"
          className="btn-ghost text-warn!"
          onClick={async () => {
            await ws.actions.deleteRelationship(r.id);
            onDeleted();
          }}
        >
          관계 삭제
        </button>
      </div>
    </section>
  );
}

/** 장 상세의 씬 목록·편집 (F33, docs/02 §9.5) */
function ScenesBox({ c, no, ws }: { c: Chapter; no: number; ws: Workspace }) {
  const scenes = ws.bundle!.scenes.filter((s) => s.chapterId === c.id);
  const [open, setOpen] = useState<string | null>(null);
  if (!scenes.length) return null;
  const move = (i: number, d: -1 | 1) => {
    const ids = scenes.map((s) => s.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    void ws.actions.reorderScenes(c.id, ids);
  };
  return (
    <section aria-label={`${no}장 씬`} className="flex flex-col gap-2 rounded-[10px] border border-accent-line bg-accent-softer p-3">
      <div className="flex items-center gap-2">
        <b className="text-[13px] font-medium text-accent-ink">씬 {scenes.length}개</b>
        <span className="text-[11px] text-faint">· 이 장에 속함</span>
        <button
          type="button"
          className="btn-ghost ml-auto px-1.5! py-0.5! text-[12px]"
          onClick={() => confirm(`${no}장의 씬 ${scenes.length}개를 모두 지울까요?`) && ws.actions.clearScenes(c.id)}
        >
          모두 지우기
        </button>
      </div>
      <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
        {scenes.map((s, i) => (
          <li key={s.id} className="rounded-lg border border-accent-line bg-surface">
            <div className="flex items-center gap-1 px-2 py-1.5">
              <button type="button" className="min-w-0 flex-1 truncate text-left text-[13px]" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                <span className="text-[11px] text-muted">씬 {i + 1}</span> {s.title}
              </button>
              <button type="button" className="btn-ghost px-1! py-0! text-[12px]" aria-label={`씬 ${i + 1} 위로`} disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button type="button" className="btn-ghost px-1! py-0! text-[12px]" aria-label={`씬 ${i + 1} 아래로`} disabled={i === scenes.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
            </div>
            {open === s.id && <SceneEditor key={s.id} s={s} no={no} i={i} ws={ws} />}
          </li>
        ))}
      </ol>
      <button type="button" className="rounded-lg border border-dashed border-accent-light py-1.5 text-[12px] text-accent-ink hover:bg-surface" onClick={async () => {
        const r = await ws.actions.addScene(c.id);
        if (r) setOpen(r.scene.id);
      }}>
        + 씬 추가
      </button>
      <span className="text-[11px] text-muted">장 순서를 옮기면 씬도 함께 움직입니다.</span>
    </section>
  );
}

function SceneEditor({ s, no, i, ws }: { s: Scene; no: number; i: number; ws: Workspace }) {
  const u = (p: Partial<Scene>) => ws.actions.updateScene(s.id, p);
  const id = `sc-${s.id.slice(0, 8)}`;
  return (
    <div className="flex flex-col gap-2 border-t border-accent-line p-2">
      <Field id={`${id}-t`} label="제목" value={s.title} onSave={(v) => u({ title: v })} />
      <Field id={`${id}-s`} label="요약" value={s.summary} onSave={(v) => u({ summary: v })} multiline />
      <Field id={`${id}-p`} label="심리" value={s.psychology} onSave={(v) => u({ psychology: v })} multiline />
      <Field id={`${id}-e`} label="주변 서술" value={s.setting} onSave={(v) => u({ setting: v })} multiline />
      <Field id={`${id}-n`} label="서사" value={s.narrative} onSave={(v) => u({ narrative: v })} multiline />
      <Field id={`${id}-x`} label="이미지 표정 (비우면 심리·긴장도로 자동)" value={s.expression} onSave={(v) => u({ expression: v })} />
      <label className="flex items-center gap-2 text-[12px] text-muted">
        이미지 구성
        <select className="rounded border border-accent-line bg-transparent px-1 py-0.5 text-[12px]" value={s.imageMode} onChange={(e) => u({ imageMode: e.target.value as ImageMode })}>
          <option value="auto">자동 (등장 인물)</option>
          <option value="small">인물 작게 (배경 중심)</option>
          <option value="scenery">배경만 (인물 없음)</option>
        </select>
      </label>
      <SceneImages sceneId={s.id} title={s.title} onChange={() => void ws.reload()} />
      <div className="flex items-center gap-2 text-[12px] text-muted">
        긴장도 {s.tension}
        {s.focus.map((f) => (
          <span key={f} className="chip text-[11px]!">
            {FOCUS_SHORT[f]}
          </span>
        ))}
        <button type="button" className="btn-ghost ml-auto text-warn!" onClick={() => confirm(`${no}장 씬 ${i + 1} “${s.title}”을(를) 삭제할까요?`) && ws.actions.deleteScene(s.id)}>
          씬 삭제
        </button>
      </div>
    </div>
  );
}

function ChapterDetail({ c, ws, onRegenerate, onDerive, onDetail, onDeleted }: { c: Chapter; ws: Workspace; onRegenerate: () => void; onDerive: () => void; onDetail: (source?: DetailSource) => void; onDeleted: () => void }) {
  const b = ws.bundle!;
  const no = b.chapters.findIndex((x) => x.id === c.id) + 1;
  const u = (p: Partial<Chapter>) => ws.actions.updateChapter(c.id, p);
  const [t, setT] = useState(c.tension);
  return (
    <section className="flex flex-col gap-2.5">
      <div className="text-[12px] text-muted">
        {no}장 · {ws.acts[c.actIndex]?.name}
        {c.origin === "ai" ? " · AI 구성" : ""}
      </div>
      <Field id="ch-title" label="제목" value={c.title} onSave={(v) => u({ title: v })} />
      <Field id="ch-summary" label="요약" value={c.summary} onSave={(v) => u({ summary: v })} multiline />
      <div className="grid grid-cols-2 gap-2">
        <Field id="ch-beat" label="비트" value={c.beat} onSave={(v) => u({ beat: v })} />
        <Field id="ch-purpose" label="목적" value={c.purpose} onSave={(v) => u({ purpose: v })} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="ch-t" className="text-[12px] text-muted">
          긴장도 {t}
        </label>
        <input id="ch-t" type="range" min={0} max={10} step={1} value={t} onChange={(e) => setT(Number(e.target.value))} onPointerUp={() => t !== c.tension && u({ tension: t })} onKeyUp={() => t !== c.tension && u({ tension: t })} className="accent-accent" />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="ch-pov" className="text-[12px] text-muted">
          시점 인물
        </label>
        <select id="ch-pov" className="input-sm" value={c.povCharacterId ?? ""} onChange={(e) => u({ povCharacterId: e.target.value || null })}>
          <option value="">없음</option>
          {b.characters.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
        <legend className="mb-1 text-[12px] text-muted">등장 인물</legend>
        {b.characters.map((x) => {
          const on = c.characterIds.includes(x.id);
          return (
            <button
              key={x.id}
              type="button"
              aria-pressed={on}
              onClick={() => u({ characterIds: on ? c.characterIds.filter((i) => i !== x.id) : [...c.characterIds, x.id] })}
              className="rounded-full border px-2.5 py-1 text-[12px]"
              style={on ? { background: x.color, borderColor: x.color, color: "#fff" } : { borderColor: "#CFCDC6" }}
            >
              {x.name}
            </button>
          );
        })}
      </fieldset>
      <ScenesBox c={c} no={no} ws={ws} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={onRegenerate}>
          <Sparkle /> 이 장 AI 재제안
        </button>
        <button type="button" className="btn" onClick={() => onDetail("card")}>
          <Sparkle /> 이 장을 더 디테일하게 구성
        </button>
        {c.currentManuscriptId && (
          <button type="button" className="btn" onClick={() => onDetail("manuscript")}>
            <Sparkle /> 원고에서 씬 나누기
          </button>
        )}
        <button type="button" className="btn" onClick={onDerive}>
          이 장을 새 작품으로 확장
        </button>
        <button
          type="button"
          className="btn-ghost text-warn!"
          onClick={async () => {
            if (confirm(`${no}장 “${c.title}”을(를) 삭제할까요?`)) {
              await ws.actions.deleteChapter(c.id);
              onDeleted();
            }
          }}
        >
          삭제
        </button>
      </div>
    </section>
  );
}

export function SuggestionCard({ s, ws, compact }: { s: Suggestion; ws: Workspace; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const b = ws.bundle!;
  const p = s.payload as { chapter?: { title: string; summary: string }; character?: { arc: string }; evidence?: string; afterChapterId?: string };
  const target =
    s.kind === "chapter_update" || s.kind === "chapter_detail"
      ? b.chapters.find((c) => c.id === s.targetId)
      : s.kind === "chapter_add" && p.afterChapterId
        ? b.chapters.find((c) => c.id === p.afterChapterId)
        : null;
  const targetNo = target ? b.chapters.indexOf(target) + 1 : null;
  const head =
    s.kind === "chapter_detail"
      ? `씬 구성${targetNo ? ` · ${targetNo}장` : ""}`
      : s.kind === "chapter_add" ? `장 추가${targetNo ? ` · ${targetNo}장 뒤` : ""}` : s.kind === "chapter_update" ? `장 수정${targetNo ? ` · ${targetNo}장` : ""}` : s.kind === "character_update" ? `인물 수정 · ${b.characters.find((c) => c.id === s.targetId)?.name ?? ""}` : "관계 추가";
  const run = async (a: "adopt" | "dismiss" | "retry") => {
    setBusy(true);
    await ws.actions.suggestion(s.id, a);
    setBusy(false);
  };
  return (
    <div className={`flex flex-col gap-2 rounded-[10px] p-3 ${compact ? "border-2 border-dashed border-accent-mid bg-accent-softer" : "border border-accent-line bg-accent-softer"}`}>
      <div className="text-[12px] font-medium text-accent-ink">AI 제안 · {head}</div>
      {p.chapter?.title && <b className="font-medium">{p.chapter.title}</b>}
      {s.kind === "chapter_detail" && (
        <ol className="m-0 list-decimal pl-5 text-[12px]">
          {(s.payload as unknown as DetailPayload).scenes.map((x, i) => (
            <li key={i}>{x.title}</li>
          ))}
        </ol>
      )}
      <p className="m-0 text-[13px]">{s.rationale}</p>
      {p.evidence && !compact && <p className="m-0 text-[12px] text-muted">근거: “{p.evidence}”</p>}
      <div className="flex gap-2">
        <button type="button" className="btn-primary px-3! py-1.5!" disabled={busy} onClick={() => run("adopt")}>
          채택
        </button>
        {!compact && (
          <button type="button" className="btn px-3! py-1.5!" disabled={busy} onClick={() => run("retry")}>
            다른 안
          </button>
        )}
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => run("dismiss")}>
          무시
        </button>
      </div>
    </div>
  );
}

export function RightPanel({
  ws,
  selection,
  onSelect,
  onRegenerate,
  onShowChapters,
  onDerive,
  onDetail,
  regenRunning,
}: {
  ws: Workspace;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onRegenerate: (type: "chapter" | "character", ids: string[]) => void;
  onShowChapters: (ids: string[]) => void;
  /** 장 확장 대화상자 열기 (F23) */
  onDerive: (chapterId: string) => void;
  /** 장 세분화 대화상자 열기 (F32) */
  onDetail: (chapterId: string, source?: DetailSource) => void;
  regenRunning: boolean;
}) {
  const b = ws.bundle!;
  const pending = b.suggestions.filter((s) => s.status === "pending");
  const ch = selection?.type === "character" ? b.characters.find((c) => c.id === selection.id) : null;
  const rel = selection?.type === "relationship" ? b.relationships.find((r) => r.id === selection.id) : null;
  const chap = selection?.type === "chapter" ? b.chapters.find((c) => c.id === selection.id) : null;
  const clear = () => onSelect(null);
  return (
    <aside className="flex flex-[1_1_300px] flex-col gap-5 border-l border-line bg-surface p-5 max-[1100px]:border-t max-[1100px]:border-l-0">
      {ch && <CharacterDetail key={ch.id + ch.name + ch.role} c={ch} ws={ws} onRegenerate={() => onRegenerate("character", [ch.id])} onDeleted={clear} />}
      {rel && <RelationshipDetail key={rel.id} r={rel} ws={ws} onDeleted={clear} />}
      {chap && <ChapterDetail key={chap.id + chap.tension} c={chap} ws={ws} onRegenerate={() => onRegenerate("chapter", [chap.id])} onDerive={() => onDerive(chap.id)} onDetail={(src) => onDetail(chap.id, src)} onDeleted={clear} />}
      {!selection && <p className="m-0 text-[13px] text-muted">인물, 관계선, 장 카드를 선택하면 여기서 편집할 수 있습니다.</p>}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <Sparkle />
          <h2 className="m-0 text-[14px] font-bold">AI 제안 {pending.length}</h2>
          {regenRunning && <span className="text-[12px] text-muted">생성 중…</span>}
        </div>
        {pending.length === 0 && !regenRunning && <p className="m-0 text-[13px] text-muted">대기 중인 제안이 없습니다. 장이나 인물을 골라 AI 재제안을 요청하세요.</p>}
        {pending.map((s) => (
          <SuggestionCard key={s.id} s={s} ws={ws} />
        ))}
        {ws.issues.map((i, k) => (
          <div key={k} className={`flex flex-col gap-2 rounded-[10px] border p-3 ${i.severity === "warn" ? "border-warn-line bg-warn-bg" : "border-line bg-panel"}`}>
            <p className="m-0 text-[13px]">
              <b className={`font-bold ${i.severity === "warn" ? "text-warn" : "text-muted"}`}>{i.severity === "warn" ? "일관성 경고" : "참고"}</b> {i.message}
            </p>
            {(i.chapterIds?.length || i.characterIds?.length) && (
              <div className="flex gap-2">
                {i.chapterIds?.length ? (
                  <button type="button" className="btn px-3! py-1.5!" onClick={() => onShowChapters(i.chapterIds!)}>
                    해당 장 보기
                  </button>
                ) : null}
                {i.characterIds?.[0] && (
                  <button type="button" className="btn-ghost" onClick={() => onSelect({ type: "character", id: i.characterIds![0] })}>
                    인물 보기
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2 border-t border-line pt-4">
        <h2 className="m-0 text-[13px] font-medium text-muted">내보내기</h2>
        <div className="flex flex-wrap gap-2">
          <a className="btn hover:text-ink" href={`/api/projects/${b.project.id}/export?format=md`} download>
            Markdown 아웃라인
          </a>
          <a className="btn hover:text-ink" href={`/api/projects/${b.project.id}/export?format=json`} download>
            JSON 백업
          </a>
          <a
            className="btn hover:text-ink"
            href={`/api/projects/${b.project.id}/export-web`}
            download
            title="공개 사이트 관리자 페이지에 올릴 .sbpub.zip (원고 원문·AI 기록 제외, 선택된 장면 이미지 포함)"
          >
            웹 공개용 내보내기
          </a>
        </div>
      </section>
    </aside>
  );
}
