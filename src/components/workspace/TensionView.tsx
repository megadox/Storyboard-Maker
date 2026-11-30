"use client";
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { chapterRanges } from "@/lib/ranges";
import type { Selection, Workspace } from "./useWorkspace";

const ACT_FILL = ["#F5F7FE", "#FFFFFF"];

export function TensionView({ ws, onSelect }: { ws: Workspace; onSelect: (s: Selection) => void }) {
  const b = ws.bundle!;
  const chapters = ws.acts.flatMap((a) => b.chapters.filter((c) => c.actIndex === a.index));
  const data = chapters.map((c, i) => ({ no: i + 1, tension: c.tension, title: c.title, id: c.id }));
  const areas = chapterRanges(ws.acts.map((a) => chapters.filter((c) => c.actIndex === a.index).length))
    .map((r, i) => ({ name: ws.acts[i].name, x1: r.from - 0.5, x2: r.to + 0.5, n: r.count }))
    .filter((r) => r.n > 0);

  if (!chapters.length) return <p className="text-muted">장이 없습니다.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="h-[340px] rounded-xl border border-line bg-surface p-4">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 20, right: 16, bottom: 4, left: -16 }} onClick={(e) => {
            const i = (e as { activeTooltipIndex?: number | string } | null)?.activeTooltipIndex;
            const d = i != null ? data[Number(i)] : undefined;
            if (d) onSelect({ type: "chapter", id: d.id });
          }}>
            {areas.map((a, i) => (
              <ReferenceArea key={a.name + i} x1={a.x1} x2={a.x2} fill={ACT_FILL[i % 2]} fillOpacity={1} label={{ value: a.name, position: "insideTop", fontSize: 12, fill: "#5F5E66" }} />
            ))}
            <CartesianGrid stroke="#E3E2DC" vertical={false} />
            <XAxis dataKey="no" type="number" domain={[0.5, data.length + 0.5]} ticks={data.map((d) => d.no)} tick={{ fontSize: 12, fill: "#5F5E66" }} tickFormatter={(v) => `${v}장`} />
            <YAxis domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} tick={{ fontSize: 12, fill: "#5F5E66" }} />
            <Tooltip formatter={(v) => [v, "긴장도"]} labelFormatter={(no) => `${no}장 · ${data[Number(no) - 1]?.title ?? ""}`} />
            <Line type="monotone" dataKey="tension" stroke="#2F55D4" strokeWidth={2.5} dot={{ r: 4, fill: "#2F55D4" }} activeDot={{ r: 6 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        {chapters.map((c, i) => (
          <div key={c.id + c.tension} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
            <label htmlFor={`t-${c.id}`} className="min-w-0 flex-1 truncate text-[12px]" title={c.title}>
              {i + 1}장 {c.title}
            </label>
            <input
              id={`t-${c.id}`}
              type="number"
              min={0}
              max={10}
              defaultValue={c.tension}
              className="input-sm w-14!"
              onBlur={(e) => {
                const v = Math.max(0, Math.min(10, Math.round(Number(e.target.value))));
                if (!Number.isNaN(v) && v !== c.tension) void ws.actions.updateChapter(c.id, { tension: v });
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
