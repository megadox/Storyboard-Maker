"use client";
import { useState } from "react";
import { ROLE_LABEL } from "@/lib/labels";
import { chapterRanges, rangeLabel } from "@/lib/ranges";
import type { Workspace, Selection } from "./useWorkspace";

/** 아바타 글자: 여러 단어면 마지막 단어의 첫 글자, 아니면 첫 글자 */
export const initial = (name: string) => (name.trim().split(/\s+/).at(-1) ?? "?").slice(0, 1);

export function LeftPanel({ ws, selection, onSelect }: { ws: Workspace; selection: Selection; onSelect: (s: Selection) => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const b = ws.bundle!;
  const ranges = chapterRanges(ws.acts.map((a) => b.chapters.filter((c) => c.actIndex === a.index).length));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const r = await ws.actions.addCharacter(name.trim());
    setName("");
    setAdding(false);
    if (r) onSelect({ type: "character", id: r.character.id });
  }

  return (
    <aside className="flex flex-[0_1_248px] flex-col gap-5 border-r border-line bg-surface px-4 py-5 max-[1100px]:flex-[1_1_100%] max-[1100px]:border-r-0 max-[1100px]:border-b">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-[13px] font-medium text-muted">등장인물 {b.characters.length}</h2>
          <button type="button" className="rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] hover:bg-panel" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
            + 추가
          </button>
        </div>
        {adding && (
          <form onSubmit={add} className="flex gap-1.5">
            <label htmlFor="new-char" className="sr-only">
              새 인물 이름
            </label>
            <input id="new-char" autoFocus className="input-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" maxLength={60} />
            <button type="submit" className="btn-primary px-2.5! py-1!">
              추가
            </button>
          </form>
        )}
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {b.characters.map((c) => {
            const active = selection?.type === "character" && selection.id === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onSelect({ type: "character", id: c.id })}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left ${active ? "bg-accent-soft" : "hover:bg-panel"}`}
                  aria-pressed={active}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white" style={{ background: c.color }}>
                    {initial(c.name)}
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate font-medium">{c.name}</b>
                    <span className="block text-[12px] text-muted">{ROLE_LABEL[c.role]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-col gap-1.5">
        <h2 className="m-0 text-[13px] font-medium text-muted">
          구조 · {ws.structure?.title ?? "직접 구성"} {b.chapters.length}장
        </h2>
        {ranges.map((r, i) => (
          <div key={ws.acts[i].index} className="text-[13px]">
            {ws.acts[i].name} · {rangeLabel(r)}
          </div>
        ))}
      </div>
    </aside>
  );
}
