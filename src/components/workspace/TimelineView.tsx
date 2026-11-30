"use client";
import { ROLE_LABEL } from "@/lib/labels";
import type { Selection, Workspace } from "./useWorkspace";

/** 인물 × 장 등장 격자. 칸을 누르면 등장 여부를 토글 */
export function TimelineView({ ws, onSelect }: { ws: Workspace; onSelect: (s: Selection) => void }) {
  const b = ws.bundle!;
  const chapters = ws.acts.flatMap((a) => b.chapters.filter((c) => c.actIndex === a.index));
  if (!chapters.length) return <p className="text-muted">장이 없습니다. 플롯보드에서 장을 추가하세요.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface">
      <table className="border-collapse text-[12px]">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 min-w-[140px] border-b border-line bg-surface p-2 text-left font-medium text-muted">인물 \ 장</th>
            {chapters.map((c, i) => (
              <th key={c.id} className="border-b border-l border-line p-1.5 font-medium" title={c.title}>
                <button type="button" className="w-9 text-center hover:text-accent" onClick={() => onSelect({ type: "chapter", id: c.id })}>
                  {i + 1}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.characters.map((p) => (
            <tr key={p.id}>
              <th className="sticky left-0 z-10 border-b border-line bg-surface p-2 text-left font-normal">
                <button type="button" className="flex items-center gap-2 hover:text-accent" onClick={() => onSelect({ type: "character", id: p.id })}>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted">{ROLE_LABEL[p.role]}</span>
                </button>
              </th>
              {chapters.map((c, i) => {
                const pov = c.povCharacterId === p.id;
                const on = pov || c.characterIds.includes(p.id);
                return (
                  <td key={c.id} className="border-b border-l border-line p-0 text-center">
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`${p.name} ${i + 1}장 ${on ? "등장" : "미등장"}${pov ? " (시점)" : ""}`}
                      disabled={pov}
                      title={pov ? "시점 인물" : undefined}
                      onClick={() => ws.actions.updateChapter(c.id, { characterIds: on ? c.characterIds.filter((x) => x !== p.id) : [...c.characterIds, p.id] })}
                      className="flex h-8 w-full items-center justify-center hover:bg-panel"
                    >
                      {on && <span className="h-3.5 w-3.5 rounded-full" style={{ background: p.color, outline: pov ? "2px solid #1B1B1F" : undefined, outlineOffset: 1 }} />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 border-t border-line p-2 text-[12px] text-muted">칸을 눌러 등장 여부를 바꿉니다. 테두리가 있는 점은 시점 인물입니다.</p>
    </div>
  );
}
