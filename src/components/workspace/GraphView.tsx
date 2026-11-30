"use client";
import "@xyflow/react/dist/style.css";
import {
  BaseEdge,
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type EdgeProps,
  applyNodeChanges,
  getStraightPath,
  useInternalNode,
  type NodeChange,
} from "@xyflow/react";
import { toPng } from "html-to-image";
import { useEffect, useMemo, useRef, useState } from "react";
import { REL_COLOR, REL_LABEL, ROLE_LABEL } from "@/lib/labels";
import { ROLES } from "@/lib/schemas";
import type { Character, Role } from "@/lib/types";
import { initial } from "./LeftPanel";
import type { Selection, Workspace } from "./useWorkspace";

type CharNodeData = { c: Character; selected: boolean; dim: boolean };

function CharNode({ data }: NodeProps<Node<CharNodeData>>) {
  const { c, selected, dim } = data;
  return (
    <div className={`flex w-[120px] flex-col items-center gap-1 transition-opacity ${dim ? "opacity-30" : ""}`}>
      <Handle type="target" position={Position.Top} className="opacity-0!" />
      <div
        className="flex h-14 w-14 items-center justify-center rounded-full text-[18px] font-bold text-white"
        style={{ background: c.color, boxShadow: selected ? `0 0 0 4px #fff, 0 0 0 6px ${c.color}` : "0 1px 2px rgba(0,0,0,.15)" }}
      >
        {initial(c.name)}
      </div>
      <div className="rounded-md bg-surface/90 px-1.5 text-center leading-tight">
        <div className="text-[13px] font-medium">{c.name}</div>
        <div className="text-[11px] text-muted">{ROLE_LABEL[c.role]}</div>
      </div>
      <Handle type="source" position={Position.Bottom} className="h-3! w-3! border-2! border-white! bg-accent!" />
    </div>
  );
}
const nodeTypes = { char: CharNode };

const AVATAR_R = 28;
/** 아바타 중심 사이 직선, 원 테두리에서 시작·끝 (플로팅 엣지) */
function FloatingEdge({ id, source, target, style, markerEnd, label, labelStyle, labelBgStyle, labelBgPadding }: EdgeProps) {
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  if (!s || !t) return null;
  const c = (n: typeof s) => ({ x: n.internals.positionAbsolute.x + (n.measured.width ?? 120) / 2, y: n.internals.positionAbsolute.y + AVATAR_R });
  const a = c(s);
  const b = c(t);
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / d;
  const uy = (b.y - a.y) / d;
  const gap = AVATAR_R + 4;
  const [path, lx, ly] = getStraightPath({ sourceX: a.x + ux * gap, sourceY: a.y + uy * gap, targetX: b.x - ux * (gap + 2), targetY: b.y - uy * (gap + 2) });
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} label={label} labelX={lx} labelY={ly} labelStyle={labelStyle} labelBgStyle={labelBgStyle} labelBgPadding={labelBgPadding} labelBgBorderRadius={4} interactionWidth={16} />;
}
const edgeTypes = { floating: FloatingEdge };

/** 저장된 좌표가 없으면 원형 배치 */
function layout(chars: Character[]) {
  const R = Math.max(180, chars.length * 34);
  return chars.map((c, i) => {
    if (c.posX != null && c.posY != null) return { x: c.posX, y: c.posY };
    const a = (i / Math.max(1, chars.length)) * Math.PI * 2 - Math.PI / 2;
    return { x: 360 + R * Math.cos(a), y: 260 + R * Math.sin(a) };
  });
}

function Graph({ ws, selection, onSelect }: { ws: Workspace; selection: Selection; onSelect: (s: Selection) => void }) {
  const b = ws.bundle!;
  const total = b.chapters.length;
  const [at, setAt] = useState<number>(0); // 0 = 전체(모든 관계, 숨김 포함)
  const [roles, setRoles] = useState<Set<Role>>(new Set(ROLES));
  const wrap = useRef<HTMLDivElement>(null);

  const positions = useMemo(() => layout(b.characters), [b.characters]);
  const visibleIds = useMemo(() => new Set(b.characters.filter((c) => roles.has(c.role)).map((c) => c.id)), [b.characters, roles]);

  const baseNodes: Node<CharNodeData>[] = useMemo(
    () =>
      b.characters.map((c, i) => ({
        id: c.id,
        type: "char",
        position: positions[i],
        data: { c, selected: selection?.type === "character" && selection.id === c.id, dim: !visibleIds.has(c.id) },
      })),
    [b.characters, positions, selection, visibleIds],
  );
  const [nodes, setNodes] = useState(baseNodes);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 서버 상태와 동기화
  useEffect(() => setNodes(baseNodes), [baseNodes]);

  const edges: Edge[] = useMemo(
    () =>
      b.relationships
        .filter((r) => visibleIds.has(r.sourceId) && visibleIds.has(r.targetId))
        .filter((r) => {
          if (!at) return true;
          if (r.validFrom != null && at < r.validFrom) return false;
          if (r.validTo != null && at > r.validTo) return false;
          return true;
        })
        .map((r) => {
          const color = REL_COLOR[r.type];
          const sel = selection?.type === "relationship" && selection.id === r.id;
          const hiddenNow = r.hidden && (!at || (r.validFrom != null && at < r.validFrom));
          return {
            id: r.id,
            source: r.sourceId,
            target: r.targetId,
            label: `${r.label}${r.hidden ? " (숨김)" : ""}`,
            labelStyle: { fontSize: 12, fill: "#1B1B1F" },
            labelBgStyle: { fill: "#fff" },
            labelBgPadding: [4, 2] as [number, number],
            style: { stroke: color, strokeWidth: 1 + r.strength * 0.6 + (sel ? 1.5 : 0), strokeDasharray: hiddenNow ? "6 5" : undefined, opacity: sel || !selection ? 1 : 0.75 },
            markerEnd: r.direction === "one" ? { type: MarkerType.ArrowClosed, color } : undefined,
            type: "floating",
          } satisfies Edge;
        }),
    [b.relationships, visibleIds, at, selection],
  );

  const onNodesChange = (ch: NodeChange<Node<CharNodeData>>[]) => setNodes((ns) => applyNodeChanges(ch, ns));
  const onConnect = async (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    const r = await ws.actions.addRelationship(c.source, c.target);
    if (r) onSelect({ type: "relationship", id: r.relationship.id });
  };

  async function exportPng() {
    const el = wrap.current?.querySelector(".react-flow__viewport")?.parentElement as HTMLElement | undefined;
    if (!el) return;
    const url = await toPng(el, { backgroundColor: "#ffffff", pixelRatio: 2 });
    const a = document.createElement("a");
    a.href = url;
    a.download = `${b.project.title}-인물관계도.png`;
    a.click();
  }

  const usedTypes = [...new Set(b.relationships.map((r) => r.type))];

  return (
    <div className="flex h-full min-h-[560px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="chap-slider" className="text-[13px] text-muted">
          시점
        </label>
        <input id="chap-slider" type="range" min={0} max={total} value={at} onChange={(e) => setAt(Number(e.target.value))} className="w-48 accent-accent" disabled={!total} />
        <span className="w-24 text-[13px] font-medium">{at ? `${at}장 시점` : "전체 보기"}</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="역할 필터">
          {ROLES.map((r) => {
            const on = roles.has(r);
            return (
              <button
                key={r}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setRoles((s) => {
                    const n = new Set(s);
                    if (on) n.delete(r);
                    else n.add(r);
                    return n;
                  })
                }
                className={`rounded-full border px-2.5 py-1 text-[12px] ${on ? "border-accent bg-accent-soft text-accent-ink" : "border-line text-muted"}`}
              >
                {ROLE_LABEL[r]}
              </button>
            );
          })}
        </div>
        <button type="button" className="btn ml-auto" onClick={exportPng}>
          PNG 내보내기
        </button>
      </div>
      <div ref={wrap} className="relative min-h-[480px] flex-1 overflow-hidden rounded-xl border border-line bg-surface">
        {b.characters.length === 0 ? (
          <p className="p-6 text-muted">인물이 없습니다. 왼쪽에서 인물을 추가하세요.</p>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            connectionRadius={60}
            onNodesChange={onNodesChange}
            onNodeDragStop={(_, n) => ws.actions.updateCharacter(n.id, { posX: Math.round(n.position.x), posY: Math.round(n.position.y) })}
            onNodeClick={(_, n) => onSelect({ type: "character", id: n.id })}
            onEdgeClick={(_, e) => onSelect({ type: "relationship", id: e.id })}
            onPaneClick={() => onSelect(null)}
            onConnect={onConnect}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.3}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} color="#E3E2DC" />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
        {usedTypes.map((t) => (
          <span key={t} className="flex items-center gap-1.5">
            <span className="h-0.5 w-5" style={{ background: REL_COLOR[t] }} />
            {REL_LABEL[t]}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="w-5 border-t-2 border-dashed border-faint" />
          숨겨진 관계
        </span>
        <span>· 인물 아래 점을 끌어 다른 인물에 놓으면 관계가 생깁니다</span>
      </div>
    </div>
  );
}

export function GraphView(props: { ws: Workspace; selection: Selection; onSelect: (s: Selection) => void }) {
  return (
    <ReactFlowProvider>
      <Graph {...props} />
    </ReactFlowProvider>
  );
}
