"use client";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useMemo, useState } from "react";
import type { Chapter, Scene } from "@/lib/types";
import { FOCUS_SHORT } from "@/lib/labels";
import { SceneTree } from "./SceneTree";
import { SuggestionCard } from "./RightPanel";
import type { Selection, Workspace } from "./useWorkspace";
import { ZoomThumb } from "./ImageViewer";

type Cols = Record<string, string[]>; // "act-<n>" → chapter ids

const colKey = (i: number) => `act-${i}`;

function buildCols(chapters: Chapter[], actCount: number): Cols {
  const cols: Cols = {};
  for (let i = 0; i < actCount; i++) cols[colKey(i)] = [];
  for (const c of chapters) (cols[colKey(c.actIndex)] ??= []).push(c.id);
  return cols;
}

function TensionBar({ v }: { v: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`긴장도 ${v}`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-chip">
        <div className="h-full rounded-full" style={{ width: `${v * 10}%`, background: v >= 8 ? "#C2410C" : v >= 5 ? "#2F55D4" : "#A9B8EE" }} />
      </div>
      <span className="w-4 text-right text-[11px] text-muted">{v}</span>
    </div>
  );
}

function Card({
  c,
  no,
  ws,
  active,
  picked,
  onPick,
  onSelect,
  dragging,
  scenes = [],
  open = false,
  onToggle,
}: {
  c: Chapter;
  no: number;
  ws: Workspace;
  active: boolean;
  picked: boolean;
  onPick: () => void;
  onSelect: () => void;
  dragging?: boolean;
  scenes?: Scene[];
  open?: boolean;
  onToggle?: () => void;
}) {
  const b = ws.bundle!;
  const pov = b.characters.find((x) => x.id === c.povCharacterId);
  const people = c.characterIds.map((id) => b.characters.find((x) => x.id === id)).filter(Boolean).slice(0, 5);
  return (
    <div
      onClick={(e) => (e.target as HTMLElement).tagName !== "INPUT" && onSelect()}
      className={`flex flex-col gap-1.5 rounded-[10px] border bg-surface p-3 text-left ${active ? "border-accent shadow-[0_0_0_3px_#E8EDFC]" : "border-line"} ${dragging ? "shadow-lg" : ""}`}
    >
      <div className="flex items-center gap-2">
        <input type="checkbox" checked={picked} onChange={onPick} aria-label={`${no}장 AI 재제안 대상으로 선택`} className="accent-accent" onPointerDown={(e) => e.stopPropagation()} />
        <span className="text-[12px] text-muted">{no}장</span>
        {c.beat && <span className="chip truncate text-[11px]! text-muted">{c.beat}</span>}
        {scenes.length > 0 && <span className="chip ml-auto shrink-0 bg-accent-soft! text-[11px]! text-accent-ink">씬 {scenes.length}</span>}
      </div>
      <button type="button" onClick={(e) => (e.stopPropagation(), onSelect())} onPointerDown={(e) => e.stopPropagation()} className="text-left">
        <b className="block font-medium">{c.title || "제목 없음"}</b>
        {c.summary && <span className="mt-0.5 line-clamp-2 block text-[12px] text-muted">{c.summary}</span>}
      </button>
      <TensionBar v={c.tension} />
      <div className="flex items-center gap-1">
        {people.map((p) => (
          <span key={p!.id} title={p!.name} className="h-2.5 w-2.5 rounded-full" style={{ background: p!.color, outline: p!.id === pov?.id ? "2px solid #1B1B1F" : undefined, outlineOffset: 1 }} />
        ))}
        {pov && <span className="ml-1 text-[11px] text-muted">시점 {pov.name}</span>}
      </div>
      {scenes.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => (e.stopPropagation(), onToggle?.())}
            className="flex w-full items-center gap-1.5 rounded-md border border-accent-line bg-accent-softer px-2 py-0.5 text-left text-[12px] text-accent-ink"
          >
            {open ? "▾" : "▸"} 씬 {scenes.length}개
          </button>
          {open && (
            <ol aria-label={`${no}장 씬`} className="m-0 ml-2.5 flex list-none flex-col gap-1.5 border-l-2 border-accent-light p-0 pl-2.5">
              {scenes.map((s, i) => (
                <li key={s.id} className="rounded-lg border border-accent-line bg-accent-softer px-2 py-1.5">
                  {ws.bundle?.sceneImages?.[s.id] && <ZoomThumb id={ws.bundle.sceneImages[s.id]} label={`${s.title} 장면 이미지`} className="mb-1 block aspect-video w-full rounded object-cover" />}
                  <div className="text-[11px] text-muted">
                    {no}장 · 씬 {i + 1}
                  </div>
                  <div className="text-[13px] font-medium">{s.title}</div>
                  {s.focus.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {s.focus.map((f) => (
                        <span key={f} className="chip text-[10px]! text-muted">
                          {FOCUS_SHORT[f]}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

function SortableCard(props: Omit<React.ComponentProps<typeof Card>, "dragging">) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.c.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }} {...attributes} {...listeners} className="cursor-grab touch-none">
      <Card {...props} />
    </div>
  );
}

function Column({ id, children }: { id: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={`flex min-h-24 flex-col gap-2 rounded-lg p-1 ${isOver ? "bg-accent-softer" : ""}`}>
      {children}
    </div>
  );
}

export function PlotBoard({
  ws,
  selection,
  onSelect,
  onRegenerate,
  highlight,
  board = "card",
  onBoard,
}: {
  ws: Workspace;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onRegenerate: (ids: string[]) => void;
  highlight: string[];
  /** F33: 카드 / 트리 보기 */
  board?: "card" | "tree";
  onBoard?: (m: "card" | "tree") => void;
}) {
  const b = ws.bundle!;
  const byId = useMemo(() => new Map(b.chapters.map((c) => [c.id, c])), [b.chapters]);
  const serverCols = useMemo(() => buildCols(b.chapters, ws.acts.length), [b.chapters, ws.acts.length]);
  const [cols, setCols] = useState<Cols>(serverCols);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 서버 상태와 동기화
  useEffect(() => setCols(serverCols), [serverCols]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // 씬 펼침: 전체 기본값 + 장별 덮어쓰기
  const [expandAll, setExpandAll] = useState(true);
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const scenesByChapter = useMemo(() => {
    const m = new Map<string, Scene[]>();
    for (const s of b.scenes ?? []) m.set(s.chapterId, [...(m.get(s.chapterId) ?? []), s]);
    return m;
  }, [b.scenes]);
  const scenesOf = (id: string) => scenesByChapter.get(id) ?? [];
  const isOpen = (id: string) => openMap[id] ?? expandAll;
  const toggleOpen = (id: string) => setOpenMap((m) => ({ ...m, [id]: !isOpen(id) }));
  const sceneCount = b.scenes?.length ?? 0;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const order = ws.acts.flatMap((a) => cols[colKey(a.index)] ?? []);
  const numberOf = (id: string) => order.indexOf(id) + 1;
  const pendingAdds = b.suggestions.filter((s) => s.status === "pending" && s.kind === "chapter_add");

  const findCol = (id: string) => (id in cols ? id : Object.keys(cols).find((k) => cols[k].includes(id)));

  function onDragStart(e: DragStartEvent) {
    setDragId(String(e.active.id));
  }
  function onDragOver(e: DragOverEvent) {
    const a = String(e.active.id);
    const o = e.over ? String(e.over.id) : null;
    if (!o) return;
    const from = findCol(a);
    const to = findCol(o);
    if (!from || !to || from === to) return;
    setCols((cs) => {
      const src = cs[from].filter((x) => x !== a);
      const dst = [...cs[to]];
      const idx = o in cs ? dst.length : Math.max(0, dst.indexOf(o));
      dst.splice(idx, 0, a);
      return { ...cs, [from]: src, [to]: dst };
    });
  }
  function onDragEnd(e: DragEndEvent) {
    setDragId(null);
    const a = String(e.active.id);
    const o = e.over ? String(e.over.id) : null;
    let next = cols;
    if (o) {
      const col = findCol(a);
      if (col && cols[col].includes(o) && a !== o) {
        next = { ...cols, [col]: arrayMove(cols[col], cols[col].indexOf(a), cols[col].indexOf(o)) };
        setCols(next);
      }
    }
    const items = Object.entries(next).flatMap(([k, ids]) => ids.map((id, i) => ({ id, actIndex: Number(k.slice(4)), orderIndex: i })));
    const changed = items.some((it) => {
      const c = byId.get(it.id);
      return !c || c.actIndex !== it.actIndex || c.orderIndex !== it.orderIndex;
    });
    if (changed) void ws.actions.reorder(items);
  }

  const togglePick = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const dragC = dragId ? byId.get(dragId) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="보드 보기" className="inline-flex overflow-hidden rounded-lg border border-line-strong bg-surface">
          {(["card", "tree"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={board === m} onClick={() => onBoard?.(m)} className={`px-3 py-1 text-[13px] ${board === m ? "bg-accent-soft font-medium text-accent-ink" : "text-muted"}`}>
              {m === "card" ? "카드" : "트리"}
            </button>
          ))}
        </div>
        <span className="text-[13px] text-muted">
          {board === "card" ? "카드를 끌어 순서와 막을 바꿀 수 있습니다." : "순서는 카드 보기에서 바꿉니다."}
          {sceneCount > 0 && ` · 세분화된 장 ${scenesByChapter.size}개 · 씬 ${sceneCount}개`}
        </span>
        {sceneCount > 0 && (
          <label className="flex items-center gap-1.5 text-[13px] text-muted">
            <input
              type="checkbox"
              className="accent-accent"
              checked={expandAll}
              onChange={(e) => {
                setExpandAll(e.target.checked);
                setOpenMap({});
              }}
            />
            씬 모두 펼치기
          </label>
        )}
        {picked.size > 0 && (
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[13px]">{picked.size}개 장 선택</span>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                onRegenerate([...picked].filter((id) => byId.has(id)));
                setPicked(new Set());
              }}
            >
              선택한 장 AI 재제안
            </button>
            <button type="button" className="btn-ghost" onClick={() => setPicked(new Set())}>
              선택 해제
            </button>
          </div>
        )}
      </div>
      {board === "tree" ? (
        <SceneTree ws={ws} chapters={order.map((id) => byId.get(id)!).filter(Boolean)} scenesOf={scenesOf} isOpen={isOpen} onToggle={toggleOpen} selection={selection} onSelect={onSelect} />
      ) : (
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => (setDragId(null), setCols(serverCols))}>
        <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${ws.acts.length}, minmax(220px, 1fr))` }}>
          {ws.acts.map((a) => {
            const key = colKey(a.index);
            const ids = cols[key] ?? [];
            return (
              <section key={key} className="flex min-w-0 flex-col gap-2 rounded-xl bg-panel p-3" aria-label={a.name}>
                <div className="flex items-center justify-between px-1">
                  <h3 className="m-0 text-[14px] font-bold">{a.name}</h3>
                  <span className="text-[12px] text-muted">{ids.length}장</span>
                </div>
                <SortableContext id={key} items={ids} strategy={verticalListSortingStrategy}>
                  <Column id={key}>
                    {ids.map((id) => {
                      const c = byId.get(id);
                      if (!c) return null;
                      const adds = pendingAdds.filter((s) => (s.payload as { afterChapterId?: string }).afterChapterId === id);
                      return (
                        <div key={id} className={`flex flex-col gap-2 rounded-[12px] ${highlight.includes(id) ? "ring-2 ring-warn-main ring-offset-2 ring-offset-panel" : ""}`}>
                          <SortableCard
                            c={c}
                            no={numberOf(id)}
                            ws={ws}
                            active={selection?.type === "chapter" && selection.id === id}
                            picked={picked.has(id)}
                            onPick={() => togglePick(id)}
                            onSelect={() => onSelect({ type: "chapter", id })}
                            scenes={scenesOf(id)}
                            open={isOpen(id)}
                            onToggle={() => toggleOpen(id)}
                          />
                          {adds.map((s) => (
                            <SuggestionCard key={s.id} s={s} ws={ws} compact />
                          ))}
                        </div>
                      );
                    })}
                  </Column>
                </SortableContext>
                <button
                  type="button"
                  className="rounded-lg border border-dashed border-line-strong py-2 text-[13px] text-muted hover:bg-surface hover:text-ink"
                  onClick={async () => {
                    const r = await ws.actions.addChapter(a.index);
                    if (r) onSelect({ type: "chapter", id: r.chapter.id });
                  }}
                >
                  + 장 추가
                </button>
              </section>
            );
          })}
        </div>
        <DragOverlay>{dragC ? <Card c={dragC} no={numberOf(dragC.id)} ws={ws} active={false} picked={picked.has(dragC.id)} onPick={() => {}} onSelect={() => {}} dragging scenes={scenesOf(dragC.id)} /> : null}</DragOverlay>
      </DndContext>
      )}
    </div>
  );
}
