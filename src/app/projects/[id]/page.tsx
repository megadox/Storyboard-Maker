"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { useRun } from "@/components/useRun";
import { GraphView } from "@/components/workspace/GraphView";
import { LeftPanel } from "@/components/workspace/LeftPanel";
import { PlotBoard } from "@/components/workspace/PlotBoard";
import { RightPanel } from "@/components/workspace/RightPanel";
import { TensionView } from "@/components/workspace/TensionView";
import { TimelineView } from "@/components/workspace/TimelineView";
import { ManuscriptView } from "@/components/manuscript/ManuscriptView";
import { useWorkspace, type Selection } from "@/components/workspace/useWorkspace";
import { DeriveDialog } from "@/components/workspace/DeriveDialog";
import { DetailDialog } from "@/components/workspace/DetailDialog";
import { LineageLinks } from "@/components/workspace/LineageLinks";
import type { DeriveMode } from "@/lib/types";
import type { DetailSource } from "@/lib/types";

const VIEWS = [
  ["plot", "플롯보드"],
  ["timeline", "타임라인"],
  ["graph", "인물관계도"],
  ["tension", "긴장도"],
  ["manuscript", "원고"],
] as const;
type View = (typeof VIEWS)[number][0];

function RegenerateDialog({ target, onClose, onSubmit }: { target: { type: "chapter" | "character"; ids: string[]; label: string }; onClose: () => void; onSubmit: (instruction: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-labelledby="regen-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form
        className="card flex w-full max-w-[480px] flex-col gap-4 p-6 shadow-xl"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSubmit(text.trim());
          setBusy(false);
        }}
      >
        <h2 id="regen-title" className="m-0 text-[18px] font-bold">
          AI 재제안 · {target.label}
        </h2>
        <p className="m-0 text-[13px] text-muted">결과는 바로 반영되지 않고 제안으로 도착합니다. 채택해야 작업공간이 바뀝니다.</p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="instr" className="font-medium">
            요청 (선택)
          </label>
          <textarea id="instr" autoFocus rows={3} className="input resize-y" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder={target.type === "chapter" ? "예: 긴장감을 더 높이고 반전을 넣어 줘" : "예: 아크를 더 입체적으로"} />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "요청 중…" : "제안 받기"}
          </button>
        </div>
      </form>
    </div>
  );
}

function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const view = (VIEWS.find(([v]) => v === sp.get("view"))?.[0] ?? "plot") as View;
  const ws = useWorkspace(id);
  const [selection, setSelection] = useState<Selection>(null);
  const [dialog, setDialog] = useState<{ type: "chapter" | "character"; ids: string[]; label: string } | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string[]>([]);
  const [derive, setDerive] = useState<{ mode: DeriveMode; chapterId: string | null } | null>(null);
  const [detailFor, setDetailFor] = useState<{ id: string; source: DetailSource } | null>(null);
  const run = useRun(runId, () => {
    setRunId(null);
    void ws.reload();
  });

  useEffect(() => {
    if (run.error) {
      ws.setError(`AI 재제안 실패: ${run.error.message}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 실패한 실행 정리
      setRunId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.error]);

  const b = ws.bundle;
  const setView = (v: View) => router.replace(`/projects/${id}?view=${v}`, { scroll: false });

  if (!b) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="p-8 text-muted">{ws.error ? <span className="text-warn">{ws.error}</span> : "불러오는 중…"}</main>
      </div>
    );
  }

  function openRegenerate(type: "chapter" | "character", ids: string[]) {
    const label =
      type === "character"
        ? (b!.characters.find((c) => c.id === ids[0])?.name ?? "인물")
        : ids.length === 1
          ? `${b!.chapters.findIndex((c) => c.id === ids[0]) + 1}장`
          : `${ids.length}개 장`;
    setDialog({ type, ids, label });
  }

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        crumb={
          <>
            <span className="font-medium text-ink">{b.project.title}</span>
            <Link href={`/projects/${id}/structures`} className="text-[13px]">
              구조 바꾸기
            </Link>
            <Link href={`/new?project=${id}`} className="text-[13px]">
              스토리 수정
            </Link>
            {b.chapters.length > 0 && (
              <button type="button" className="text-[13px] text-accent hover:underline" onClick={() => setDerive({ mode: "sequel", chapterId: null })}>
                후속편 만들기
              </button>
            )}
            <LineageLinks bundle={b} />
          </>
        }
      >
        <nav aria-label="보기" className="flex rounded-lg bg-chip p-0.5">
          {VIEWS.map(([v, label]) => (
            <button key={v} type="button" onClick={() => setView(v)} aria-current={view === v ? "page" : undefined} className={`rounded-md px-3 py-1.5 text-[13px] ${view === v ? "bg-surface font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}>
              {label}
            </button>
          ))}
        </nav>
      </Header>
      {ws.error && (
        <div role="alert" className="flex items-center gap-3 border-b border-warn-line bg-warn-bg px-6 py-2 text-[13px] text-warn">
          {ws.error}
          <button type="button" className="btn-ghost ml-auto" onClick={() => ws.setError(null)}>
            닫기
          </button>
        </div>
      )}
      {!b.project.selectedStructureId && b.chapters.length === 0 && (
        <div className="border-b border-line bg-accent-softer px-6 py-2 text-[13px]">
          아직 구조를 고르지 않았습니다. <Link href={`/projects/${id}/structures`}>구조안 고르기</Link> 또는 플롯보드에서 장을 직접 추가하세요.
        </div>
      )}
      {view === "manuscript" ? (
        <ManuscriptView
          ws={ws}
          chapterId={sp.get("ch")}
          onSelectChapter={(chid) => router.replace(`/projects/${id}?view=manuscript&ch=${chid}`, { scroll: false })}
          onOpenPlot={(chid) => {
            setView("plot");
            setSelection({ type: "chapter", id: chid });
          }}
        />
      ) : (
      <div className="flex flex-1 flex-wrap items-stretch">
        <LeftPanel ws={ws} selection={selection} onSelect={setSelection} />
        <main className="min-w-0 flex-[999_1_560px] overflow-x-auto p-5">
          {view === "plot" && (
            <PlotBoard
              ws={ws}
              selection={selection}
              onSelect={setSelection}
              onRegenerate={(ids) => openRegenerate("chapter", ids)}
              highlight={highlight}
              board={sp.get("board") === "tree" ? "tree" : "card"}
              onBoard={(m) => router.replace(`/projects/${id}?view=plot${m === "tree" ? "&board=tree" : ""}`, { scroll: false })}
            />
          )}
          {view === "timeline" && <TimelineView ws={ws} onSelect={setSelection} />}
          {view === "graph" && <GraphView ws={ws} selection={selection} onSelect={setSelection} />}
          {view === "tension" && <TensionView ws={ws} onSelect={setSelection} />}
        </main>
        <RightPanel
          ws={ws}
          selection={selection}
          onSelect={setSelection}
          onRegenerate={openRegenerate}
          regenRunning={!!runId}
          onDerive={(chid) => setDerive({ mode: "expand", chapterId: chid })}
          onDetail={(id, source = "card") => setDetailFor({ id, source })}
          onShowChapters={(ids) => {
            setHighlight(ids);
            setView("plot");
            setSelection({ type: "chapter", id: ids[0] });
            setTimeout(() => setHighlight([]), 4000);
          }}
        />
      </div>
      )}
      {detailFor && <DetailDialog key={detailFor.id + detailFor.source} ws={ws} chapterId={detailFor.id} initialSource={detailFor.source} onClose={() => setDetailFor(null)} />}
      {derive && <DeriveDialog bundle={b} mode={derive.mode} chapterId={derive.chapterId} onClose={() => setDerive(null)} />}
      {dialog && (
        <RegenerateDialog
          target={dialog}
          onClose={() => setDialog(null)}
          onSubmit={async (instruction) => {
            try {
              const r = await ws.actions.regenerate(dialog.type, dialog.ids, instruction);
              setRunId(r.runId);
              setDialog(null);
            } catch (e) {
              ws.setError((e as Error).message);
            }
          }}
        />
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <WorkspacePage />
    </Suspense>
  );
}
