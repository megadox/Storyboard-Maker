"use client";
import { FOCUS_SHORT } from "@/lib/labels";
import type { Chapter, Scene } from "@/lib/types";
import type { Selection, Workspace } from "./useWorkspace";
import { ZoomThumb } from "./ImageViewer";

export function MiniTension({ v }: { v: number }) {
  return (
    <span className="flex items-center gap-1.5" aria-label={`긴장도 ${v}`}>
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-chip">
        <span className="block h-full rounded-full" style={{ width: `${v * 10}%`, background: v >= 8 ? "#C2410C" : v >= 5 ? "#2F55D4" : "#A9B8EE" }} />
      </span>
      <span className="w-6 text-[11px] text-muted">{v}</span>
    </span>
  );
}

/** 트리 보기 (F33): 막 → 장 → 씬. 순서 바꾸기는 카드 보기에서 */
export function SceneTree({
  ws,
  chapters,
  scenesOf,
  isOpen,
  onToggle,
  selection,
  onSelect,
}: {
  ws: Workspace;
  chapters: Chapter[];
  scenesOf: (id: string) => Scene[];
  isOpen: (id: string) => boolean;
  onToggle: (id: string) => void;
  selection: Selection;
  onSelect: (s: Selection) => void;
}) {
  const grid = "grid grid-cols-[minmax(0,1fr)_110px_100px_90px] items-center gap-2 px-3 max-[640px]:grid-cols-[minmax(0,1fr)_84px]";
  const hideSm = "max-[640px]:hidden";
  return (
    <div role="tree" aria-label="장 구조" className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className={`${grid} bg-panel py-2 text-[12px] font-medium text-muted`} role="presentation">
        <span>장 / 씬</span>
        <span className={hideSm}>비트</span>
        <span>긴장도</span>
        <span className={hideSm}>초점</span>
      </div>
      {ws.acts.map((a) => {
        const list = chapters.filter((c) => c.actIndex === a.index);
        return (
          <div key={a.index} role="group" aria-label={a.name}>
            <div className="border-t border-line bg-[#FAFAF8] px-3 py-1.5 text-[12px] font-medium text-muted">{a.name}</div>
            {list.map((c) => {
              const no = chapters.indexOf(c) + 1;
              const scenes = scenesOf(c.id);
              const open = scenes.length > 0 && isOpen(c.id);
              const active = selection?.type === "chapter" && selection.id === c.id;
              return (
                <div key={c.id}>
                  <div
                    role="treeitem"
                    aria-level={1}
                    aria-selected={active}
                    aria-expanded={scenes.length ? open : undefined}
                    tabIndex={0}
                    onClick={() => onSelect({ type: "chapter", id: c.id })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect({ type: "chapter", id: c.id });
                      }
                      if (scenes.length && ((e.key === "ArrowRight" && !open) || (e.key === "ArrowLeft" && open))) {
                        e.preventDefault();
                        onToggle(c.id);
                      }
                    }}
                    className={`${grid} cursor-pointer border-t border-line py-2 hover:bg-panel ${active ? "bg-accent-softer" : ""}`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {scenes.length ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={open ? `${no}장 씬 접기` : `${no}장 씬 펼치기`}
                          className="w-4 text-faint"
                          onClick={(e) => (e.stopPropagation(), onToggle(c.id))}
                        >
                          {open ? "▾" : "▸"}
                        </button>
                      ) : (
                        <span className="w-4" />
                      )}
                      <b className="shrink-0 font-medium">{no}장</b>
                      <span className="truncate">{c.title || "제목 없음"}</span>
                      {scenes.length > 0 && <span className="chip shrink-0 bg-accent-soft! text-[11px]! text-accent-ink">씬 {scenes.length}</span>}
                    </span>
                    <span className={`truncate text-[12px] text-muted ${hideSm}`}>{c.beat}</span>
                    <MiniTension v={c.tension} />
                    <span className={hideSm} />
                  </div>
                  {open &&
                    scenes.map((s, i) => (
                      <div
                        key={s.id}
                        role="treeitem"
                        aria-level={2}
                        aria-selected={false}
                        onClick={() => onSelect({ type: "chapter", id: c.id })}
                        className={`${grid} cursor-pointer border-t border-line py-1.5 text-[13px] hover:bg-panel`}
                      >
                        <span className="relative flex min-w-0 items-center gap-1.5 pl-8">
                          <span aria-hidden="true" className="absolute top-[-10px] left-[22px] h-[calc(50%+10px)] w-2 border-b border-l border-line-strong" />
                          <span className="shrink-0 text-[11px] text-muted">
                            {no}-{i + 1}
                          </span>
                          {ws.bundle?.sceneImages?.[s.id] && <ZoomThumb id={ws.bundle.sceneImages[s.id]} label={`${s.title} 장면 이미지`} className="h-6 w-[43px] rounded-sm object-cover" />}
                          <span className="truncate">{s.title}</span>
                        </span>
                        <span className={`truncate text-[11px] text-faint ${hideSm}`}>{c.beat}</span>
                        <MiniTension v={s.tension} />
                        <span className={`flex gap-1 ${hideSm}`}>
                          {s.focus.slice(0, 2).map((f) => (
                            <span key={f} className="chip text-[11px]!">
                              {FOCUS_SHORT[f]}
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                </div>
              );
            })}
            {list.length === 0 && <div className="border-t border-line px-3 py-2 text-[12px] text-faint">장 없음</div>}
          </div>
        );
      })}
    </div>
  );
}
