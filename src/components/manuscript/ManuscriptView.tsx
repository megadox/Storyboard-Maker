"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, put } from "@/lib/api";
import { charCounts } from "@/lib/diff";
import { MS_KIND_LABEL, MS_STATUS_LABEL, STALE_LABEL } from "@/lib/labels";
import { chapterRanges, rangeLabel } from "@/lib/ranges";
import type { Chapter, ChapterManuscriptState, Manuscript, ManuscriptMeta } from "@/lib/types";
import type { Workspace } from "../workspace/useWorkspace";
import { CompareDialog, Modal, RewritePreview, StyleDialog, WriteDialog, type WriteScope } from "./Dialogs";
import { useManuscripts, type Manuscripts } from "./useManuscripts";

const fmtTime = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function StatusBadge({ st, writing }: { st: ChapterManuscriptState; writing: boolean }) {
  if (writing) return <span className="chip animate-pulse bg-accent-soft! text-[11px]! text-accent-ink">집필 중</span>;
  const tone = st.status === "empty" ? "text-faint" : st.status === "edited" ? "bg-[#e3f5e8]! text-ok" : "bg-accent-soft! text-accent-ink";
  return (
    <span className="flex items-center gap-1">
      <span className={`chip text-[11px]! ${tone}`}>{MS_STATUS_LABEL[st.status]}</span>
      {st.staleReasons.length > 0 && <span className="chip bg-warn-bg! text-[11px]! text-warn">갱신 필요</span>}
    </span>
  );
}

export function ManuscriptView({ ws, chapterId, onSelectChapter, onOpenPlot }: { ws: Workspace; chapterId: string | null; onSelectChapter: (id: string) => void; onOpenPlot: (id: string) => void }) {
  const b = ws.bundle!;
  const ms = useManuscripts(b.project.id);
  const [dialog, setDialog] = useState<null | { type: "write"; scope: WriteScope } | { type: "style" }>(null);
  const o = ms.overview;
  const chapters = b.chapters;
  const selected = chapters.find((c) => c.id === chapterId) ?? chapters[0] ?? null;
  const stateOf = (id: string) => o?.chapters.find((c) => c.chapterId === id) ?? null;
  const ranges = chapterRanges(ws.acts.map((a) => chapters.filter((c) => c.actIndex === a.index).length));
  const running = !!ms.run.runId;
  const writingId = Object.entries(ms.run.progress).find(([, p]) => p.status === "running")?.[0] ?? null;

  if (!chapters.length) {
    return (
      <div className="p-8 text-muted">
        아직 장이 없습니다. 구조안을 고르거나 플롯보드에서 장을 추가한 뒤 원고를 쓸 수 있습니다.
      </div>
    );
  }

  const progressDone = Object.values(ms.run.progress).filter((p) => p.status !== "running" && p.status !== "failed").length;
  /** 끝난 장의 알림: 분량 초과, 씬 구분선 불일치 등 */
  const notices = chapters.flatMap((c, i) => {
    const st = ms.run.progress[c.id];
    return st?.detail && st.status !== "running" && st.status !== "failed" && st.status !== "skipped" ? [{ id: c.id, text: `${i + 1}장: ${st.detail}` }] : [];
  });
  const writingState = writingId ? ms.run.progress[writingId] : null;
  const writingNo = writingId ? chapters.findIndex((c) => c.id === writingId) + 1 : 0;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* 상단 바 */}
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-5 py-3">
        {o && (
          <span className="text-[13px] text-muted">
            작성 <b className="text-ink">{o.totals.written}</b>/{o.totals.chapters}장 · 총 <b className="text-ink">{o.totals.chars.toLocaleString()}</b>자 / 목표 {o.totals.targetChars.toLocaleString()}자
          </span>
        )}
        {running && (
          <span className="flex items-center gap-2 text-[13px] text-accent-ink" role="status">
            <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
            {ms.run.kind === "rewrite" ? "구간 다시 쓰는 중…" : writingState ? `${writingNo}장 집필 중${writingState.parts && writingState.parts > 1 ? ` (파트 ${writingState.part}/${writingState.parts})` : ""} · ${progressDone}장 완료` : "준비 중…"}
            <button type="button" className="btn px-2! py-1!" onClick={() => void ms.actions.cancel()}>
              중단
            </button>
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <a className="btn" href={`/api/projects/${b.project.id}/export?format=manuscript-md`}>
            원고 Markdown
          </a>
          <a className="btn" href={`/api/projects/${b.project.id}/export?format=manuscript-txt`}>
            TXT
          </a>
          <button type="button" className="btn" onClick={() => setDialog({ type: "style" })} disabled={!o}>
            문체 설정
          </button>
          <button type="button" className="btn-primary" disabled={running} onClick={() => setDialog({ type: "write", scope: { label: "전체" } })}>
            전체 집필
          </button>
        </div>
      </div>
      {notices.length > 0 && (
        <div role="status" className="flex items-start gap-3 border-b border-warn-line bg-warn-bg px-5 py-2 text-[13px] text-warn">
          <ul className="m-0 list-none p-0">
            {notices.map((n) => (
              <li key={n.id}>{n.text}</li>
            ))}
          </ul>
        </div>
      )}
      {(ms.error || ms.run.error || ms.run.summary) && (
        <div role="alert" className={`flex items-center gap-3 border-b px-5 py-2 text-[13px] ${ms.run.summary && !ms.run.error && !ms.error ? "border-accent-line bg-accent-softer text-accent-ink" : "border-warn-line bg-warn-bg text-warn"}`}>
          {ms.error ??
            (ms.run.error
              ? ms.run.error.code === "CANCELLED"
                ? "집필을 중단했습니다. 다시 '전체 집필'을 누르면 원고가 없는 장부터 이어집니다."
                : `집필 실패${ms.run.error.chapterId ? ` (${chapters.findIndex((c) => c.id === ms.run.error!.chapterId) + 1}장)` : ""}: ${ms.run.error.message} — 이미 쓴 장은 저장되어 있고, 다시 실행하면 이 장부터 이어집니다.`
              : ms.run.summary && ms.run.kind === "write"
                ? `${ms.run.summary.written}개 장을 썼습니다${ms.run.summary.skipped ? ` (원고가 있어 건너뜀 ${ms.run.summary.skipped}개)` : ""}.`
                : "완료")}
          <button
            type="button"
            className="btn-ghost ml-auto"
            onClick={() => {
              ms.setError(null);
              ms.actions.clearRunResult();
            }}
          >
            닫기
          </button>
        </div>
      )}

      <div className="flex flex-1 flex-wrap items-stretch">
        {/* 좌측: 장 목록 */}
        <aside aria-label="장 목록" className="flex flex-[0_1_260px] flex-col gap-4 border-r border-line bg-surface px-3 py-4 max-[1100px]:flex-[1_1_100%] max-[1100px]:border-r-0 max-[1100px]:border-b">
          {ws.acts.map((a, ai) => {
            const list = chapters.filter((c) => c.actIndex === a.index);
            if (!list.length) return null;
            return (
              <div key={a.index} className="flex flex-col gap-1">
                <h2 className="m-0 px-2 text-[12px] font-medium text-muted">
                  {a.name} · {rangeLabel(ranges[ai])}
                </h2>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {list.map((c) => {
                    const st = stateOf(c.id);
                    const no = chapters.findIndex((x) => x.id === c.id) + 1;
                    const active = selected?.id === c.id;
                    return (
                      <li key={c.id}>
                        <button type="button" onClick={() => onSelectChapter(c.id)} aria-current={active ? "true" : undefined} className={`flex w-full flex-col gap-1 rounded-lg px-2.5 py-2 text-left ${active ? "bg-accent-soft" : "hover:bg-panel"}`}>
                          <span className="truncate font-medium">
                            {no}장 {c.title}
                          </span>
                          <span className="flex items-center gap-2 text-[12px] text-muted">
                            {st && <StatusBadge st={st} writing={writingId === c.id} />}
                            {st?.current ? `${st.current.charCount.toLocaleString()}자` : ""}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </aside>

        {selected && o && (
          <ChapterPane
            key={selected.id}
            chapter={selected}
            chapterNo={chapters.findIndex((c) => c.id === selected.id) + 1}
            state={stateOf(selected.id)}
            ws={ws}
            ms={ms}
            locked={running && (writingId === selected.id || ms.run.kind === "rewrite")}
            onWrite={(scope) => setDialog({ type: "write", scope })}
            onOpenPlot={() => onOpenPlot(selected.id)}
          />
        )}
      </div>

      {dialog?.type === "style" && o && <StyleDialog style={o.style} onClose={() => setDialog(null)} onSave={ms.actions.saveStyle} />}
      {dialog?.type === "write" && (
        <WriteDialog
          scope={dialog.scope}
          loadPlan={ms.actions.plan}
          onClose={() => setDialog(null)}
          onStart={async (req) => {
            await ms.actions.write(req);
          }}
        />
      )}
    </div>
  );
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "conflict" | "error";

function ChapterPane({
  chapter,
  chapterNo,
  state,
  ws,
  ms,
  locked,
  onWrite,
  onOpenPlot,
}: {
  chapter: Chapter;
  chapterNo: number;
  state: ChapterManuscriptState | null;
  ws: Workspace;
  ms: Manuscripts;
  locked: boolean;
  onWrite: (scope: WriteScope) => void;
  onOpenPlot: () => void;
}) {
  const currentId = state?.current?.id ?? null;
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [sel, setSel] = useState<{ start: number; end: number } | null>(null);
  const [rewriteAsk, setRewriteAsk] = useState(false);
  const [compare, setCompare] = useState<{ left: string; right: string } | null>(null);
  const [versions, setVersions] = useState<ManuscriptMeta[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const baseRef = useRef<string | null>(null);
  const textRef = useRef("");
  const dirtyRef = useRef(false);
  const savingRef = useRef<Promise<void> | null>(null);
  // ms 는 렌더마다 새 객체라 flush 의존성에 넣지 않는다(언마운트 저장이 매 렌더 실행되는 것 방지)
  const reloadRef = useRef(ms.reload);
  useEffect(() => {
    reloadRef.current = ms.reload;
  });

  // 원고 불러오기: 장이 바뀌었거나, 외부에서 현재 버전이 바뀌었을 때(작가가 편집 중이면 덮어쓰지 않음)
  useEffect(() => {
    if (dirtyRef.current) return;
    if (loaded && currentId === baseRef.current) return;
    let alive = true;
    if (!currentId) {
      baseRef.current = null;
      textRef.current = "";
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 원고 없는 장 초기화
      setText("");
      setLoaded(true);
      return;
    }
    api<{ manuscript: Manuscript }>(`/api/manuscripts/${currentId}`).then((r) => {
      if (!alive || dirtyRef.current) return;
      baseRef.current = r.manuscript.id;
      textRef.current = r.manuscript.body;
      setText(r.manuscript.body);
      setLoaded(true);
      setSave("idle");
    });
    return () => {
      alive = false;
    };
  }, [currentId, loaded]);

  // 버전 목록
  useEffect(() => {
    let alive = true;
    api<{ versions: ManuscriptMeta[] }>(`/api/chapters/${chapter.id}/manuscripts`).then((r) => alive && setVersions(r.versions));
    return () => {
      alive = false;
    };
  }, [chapter.id, ms.tick, currentId]);

  const flush = useCallback(async () => {
    if (savingRef.current) await savingRef.current;
    if (!dirtyRef.current) return;
    const body = textRef.current;
    setSave("saving");
    const p = (async () => {
      try {
        const r = await put<{ manuscript: ManuscriptMeta }>(`/api/chapters/${chapter.id}/manuscript`, { body, baseVersionId: baseRef.current });
        baseRef.current = r.manuscript.id;
        if (textRef.current === body) {
          dirtyRef.current = false;
          setSave("saved");
        }
        void reloadRef.current();
      } catch (e) {
        setSave(e instanceof ApiError && e.status === 409 ? "conflict" : "error");
      }
    })();
    savingRef.current = p;
    await p;
    savingRef.current = null;
  }, [chapter.id]);

  // 입력이 1.5초 멈추면 자동 저장
  useEffect(() => {
    if (save !== "dirty") return;
    const t = setTimeout(() => void flush(), 1500);
    return () => clearTimeout(t);
  }, [text, save, flush]);

  // 다른 장으로 옮길 때 남은 편집 저장
  useEffect(() => () => void flush(), [flush]);

  const counts = charCounts(text);
  const rewrite = ms.run.rewrite && ms.run.rewrite.chapterId === chapter.id ? ms.run.rewrite : null;
  const current = state?.current ?? null;
  const target = state?.targetChars ?? 0;
  const pct = target ? Math.min(100, Math.round((counts.withSpaces / target) * 100)) : 0;

  async function reloadFromServer() {
    dirtyRef.current = false;
    setLoaded(false);
    await ms.reload();
  }

  return (
    <>
      <main className="flex min-w-0 flex-[999_1_520px] flex-col gap-3 p-5">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="m-0 text-[20px] font-bold">
            {chapterNo}장 {chapter.title}
          </h1>
          {current && (
            <span className="text-[12px] text-muted">
              v{current.version} · {MS_KIND_LABEL[current.kind]}
            </span>
          )}
          <span className="ml-auto text-[12px] text-muted" aria-live="polite">
            {save === "saving" ? "저장 중…" : save === "saved" ? "저장됨" : save === "dirty" ? "편집 중" : save === "error" ? "저장 실패" : ""}
          </span>
        </div>

        {save === "conflict" && (
          <div role="alert" className="flex items-center gap-3 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-[13px] text-warn">
            다른 곳에서 원고가 바뀌어 저장하지 못했습니다. 지금 입력한 내용을 복사해 둔 뒤 다시 불러오세요.
            <button type="button" className="btn ml-auto" onClick={() => void reloadFromServer()}>
              다시 불러오기
            </button>
          </div>
        )}
        {state && state.staleReasons.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warn-line bg-warn-bg px-3 py-2 text-[13px] text-warn">
            갱신 필요 — 원고를 쓴 뒤 바뀐 것: {state.staleReasons.map((r) => STALE_LABEL[r]).join(", ")}
            <button type="button" className="btn ml-auto" disabled={locked} onClick={() => onWrite({ chapterIds: [chapter.id], label: `${chapterNo}장 다시 쓰기`, forceOverwrite: true })}>
              이 장 다시 쓰기
            </button>
          </div>
        )}
        {state?.newerVersionId && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent-line bg-accent-softer px-3 py-2 text-[13px] text-accent-ink">
            새 AI 버전 v{versions.find((v) => v.id === state.newerVersionId)?.version ?? ""}이 도착했습니다. 현재 원고는 그대로입니다.
            <button type="button" className="btn ml-auto" onClick={() => currentId && setCompare({ left: currentId, right: state.newerVersionId! })}>
              비교
            </button>
            <button type="button" className="btn-primary" onClick={() => void ms.actions.setCurrent(state.newerVersionId!)}>
              현재로 지정
            </button>
          </div>
        )}

        {!current && !text && !locked && (
          <div className="flex flex-col gap-3 rounded-xl border border-dashed border-line-strong bg-surface p-5">
            <p className="m-0 text-muted">{chapter.summary || "장 카드 요약이 없습니다."}</p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary" onClick={() => onWrite({ chapterIds: [chapter.id], label: `${chapterNo}장 쓰기` })}>
                이 장 쓰기
              </button>
              <span className="self-center text-[12px] text-muted">또는 아래에 직접 쓰기 시작하세요.</span>
            </div>
          </div>
        )}

        <label htmlFor="ms-body" className="sr-only">
          {chapterNo}장 본문
        </label>
        <textarea
          id="ms-body"
          className="input min-h-[60vh] flex-1 resize-y font-[inherit] text-[15px] leading-8"
          value={text}
          readOnly={locked || !loaded}
          placeholder={locked ? "집필 중입니다…" : "본문"}
          onChange={(e) => {
            textRef.current = e.target.value;
            dirtyRef.current = true;
            setText(e.target.value);
            setSave("dirty");
          }}
          onBlur={() => void flush()}
          onSelect={(e) => {
            const t = e.currentTarget;
            setSel(t.selectionEnd > t.selectionStart ? { start: t.selectionStart, end: t.selectionEnd } : null);
          }}
        />
        <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
          <span>
            {counts.withSpaces.toLocaleString()}자 (공백 제외 {counts.withoutSpaces.toLocaleString()}자)
          </span>
          {target > 0 && (
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-24 overflow-hidden rounded-full bg-chip" aria-hidden="true">
                <span className="block h-full bg-accent-mid" style={{ width: `${pct}%` }} />
              </span>
              목표 {target.toLocaleString()}자
            </span>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn" disabled={!sel || !current || locked} onClick={() => setRewriteAsk(true)} title="본문에서 고칠 부분을 드래그해 선택한 뒤 누르세요">
              선택 구간 다시 쓰기
            </button>
            {current && (
              <button type="button" className="btn" disabled={locked} onClick={() => onWrite({ chapterIds: [chapter.id], label: `${chapterNo}장 다시 쓰기`, forceOverwrite: true })}>
                장 전체 다시 쓰기
              </button>
            )}
          </div>
        </div>
      </main>

      {/* 우측: 카드·원고 정보·버전 */}
      <aside aria-label="장 정보" className="flex flex-[0_1_300px] flex-col gap-5 border-l border-line bg-surface px-4 py-5 max-[1100px]:flex-[1_1_100%] max-[1100px]:border-l-0 max-[1100px]:border-t">
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-[13px] font-medium text-muted">장 카드</h2>
            <button type="button" className="btn-ghost px-1! py-0! text-[12px]!" onClick={onOpenPlot}>
              플롯보드에서 편집
            </button>
          </div>
          <p className="m-0 text-[13px]">{chapter.summary || "(요약 없음)"}</p>
          <p className="m-0 text-[12px] text-muted">
            {[chapter.beat, `긴장도 ${chapter.tension}`, ws.bundle!.characters.find((c) => c.id === chapter.povCharacterId)?.name && `시점 ${ws.bundle!.characters.find((c) => c.id === chapter.povCharacterId)!.name}`].filter(Boolean).join(" · ")}
          </p>
        </section>

        {current && (
          <section className="flex flex-col gap-1.5">
            <h2 className="m-0 text-[13px] font-medium text-muted">다음 장으로 넘기는 요약</h2>
            <p className="m-0 text-[13px]">{current.summary || "(요약 없음)"}</p>
            {current.endState && <p className="m-0 text-[12px] text-muted">끝 상태: {current.endState}</p>}
            <button
              type="button"
              className="btn self-start"
              disabled={locked}
              onClick={async () => {
                setNotice("요약을 다시 만드는 중…");
                try {
                  await flush();
                  await ms.actions.resummarize(baseRef.current ?? current.id);
                  setNotice("요약을 새로 만들었습니다.");
                } catch (e) {
                  setNotice(`요약 실패: ${(e as Error).message}`);
                }
              }}
            >
              요약 다시 만들기
            </button>
          </section>
        )}

        {current && current.deviations.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h2 className="m-0 text-[13px] font-medium text-muted">카드와 다른 점</h2>
            <ul className="m-0 flex flex-col gap-1 pl-4 text-[13px]">
              {current.deviations.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
            <button
              type="button"
              className="btn self-start"
              onClick={async () => {
                try {
                  await ms.actions.toSuggestion(current.id);
                  await ws.reload();
                  setNotice("장 카드 수정 제안을 만들었습니다. 플롯보드의 AI 제안 패널에서 채택하세요.");
                } catch (e) {
                  setNotice((e as Error).message);
                }
              }}
            >
              카드에 반영 (제안)
            </button>
          </section>
        )}
        {notice && (
          <p className="m-0 text-[12px] text-accent-ink" role="status">
            {notice}
          </p>
        )}

        <section className="flex flex-col gap-1.5">
          <h2 className="m-0 text-[13px] font-medium text-muted">버전 {versions.length}</h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {versions.map((v) => {
              const isCur = v.id === currentId;
              return (
                <li key={v.id} className={`flex flex-col gap-1 rounded-lg border px-2.5 py-2 text-[12px] ${isCur ? "border-accent-line bg-accent-softer" : "border-line"}`}>
                  <span className="flex items-center gap-2">
                    <b className="font-medium">v{v.version}</b>
                    <span>{MS_KIND_LABEL[v.kind]}</span>
                    {isCur && <span className="chip bg-accent! text-[10px]! text-white">현재</span>}
                    <span className="ml-auto text-muted">{v.charCount.toLocaleString()}자</span>
                  </span>
                  <span className="text-muted">
                    {fmtTime(v.updatedAt)}
                    {v.instruction ? ` · “${v.instruction}”` : ""}
                  </span>
                  {!isCur && (
                    <span className="flex gap-1.5">
                      {currentId && (
                        <button type="button" className="btn px-2! py-0.5! text-[12px]!" onClick={() => setCompare({ left: currentId, right: v.id })}>
                          비교
                        </button>
                      )}
                      <button type="button" className="btn px-2! py-0.5! text-[12px]!" disabled={locked} onClick={() => void ms.actions.setCurrent(v.id)}>
                        현재로 지정
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
            {!versions.length && <li className="text-[12px] text-muted">아직 버전이 없습니다.</li>}
          </ul>
        </section>
      </aside>

      {rewriteAsk && sel && (
        <RewriteAsk
          segment={text.slice(sel.start, sel.end)}
          onClose={() => setRewriteAsk(false)}
          onSubmit={async (instruction) => {
            await flush();
            await ms.actions.rewrite(chapter.id, { instruction, range: sel, baseVersionId: baseRef.current });
            setRewriteAsk(false);
          }}
        />
      )}
      {rewrite && (
        <RewritePreview
          original={text.slice(rewrite.start, rewrite.end)}
          replacement={rewrite.replacement}
          note={[rewrite.note, ms.run.progress[chapter.id]?.detail].filter(Boolean).join(" — ")}
          onDiscard={() => ms.actions.clearRunResult()}
          onAdopt={async () => {
            await ms.actions.setCurrent(rewrite.manuscriptId);
            ms.actions.clearRunResult();
          }}
        />
      )}
      {compare && <CompareDialog leftId={compare.left} rightId={compare.right} onClose={() => setCompare(null)} onMakeCurrent={ms.actions.setCurrent} />}
    </>
  );
}

function RewriteAsk({ segment, onClose, onSubmit }: { segment: string; onClose: () => void; onSubmit: (instruction: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="선택 구간 다시 쓰기" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSubmit(text.trim());
          } catch (e2) {
            setErr((e2 as Error).message);
            setBusy(false);
          }
        }}
      >
        <p className="m-0 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-panel p-3 text-[13px]">{segment.length > 600 ? segment.slice(0, 600) + "…" : segment}</p>
        <p className="m-0 text-[12px] text-muted">선택 {Array.from(segment).length.toLocaleString()}자 · 결과는 새 버전으로 만들어지고, 미리보기에서 채택해야 현재 원고가 바뀝니다.</p>
        <label htmlFor="rw-instr" className="text-[12px] text-muted">
          지시문
        </label>
        <textarea id="rw-instr" autoFocus rows={2} maxLength={1000} className="input-sm resize-y" value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 긴장감을 높이고 대사를 줄여 줘" />
        {err && <p className="m-0 text-[13px] text-warn">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "요청 중…" : "다시 쓰기"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
