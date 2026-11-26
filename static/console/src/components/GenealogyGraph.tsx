import React from "react";

export interface GraphNode {
  lotId: string;
  productName: string;
  lotType: string;
  depth: number;
  inCycle: boolean;
}

export interface GraphEdge {
  edgeId: string;
  fromLotId: string;
  toLotId: string;
  edgeType: "CONSUME" | "BLEND" | "SPLIT" | "REPACK" | "REWORK";
  quantityTransferred: number;
  unit: string;
}

interface GenealogyGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedLotId: string | null;
  onSelectLot: (lotId: string) => void;
}

const EDGE_COLOR: Record<GraphEdge["edgeType"], string> = {
  CONSUME: "#64748b",
  BLEND: "#0284c7",
  SPLIT: "#0f766e",
  REPACK: "#7c3aed",
  REWORK: "#dc2626",
};

const NODE_FILL: Record<string, string> = {
  RAW_API: "#fee2e2",
  EXCIPIENT: "#fef3c7",
  PACKAGING: "#e0e7ff",
  INTERMEDIATE: "#e0f2fe",
  FINISHED_BATCH: "#ecfdf5",
};

export const GenealogyGraph: React.FC<GenealogyGraphProps> = ({
  nodes,
  edges,
  selectedLotId,
  onSelectLot,
}) => {
  if (nodes.length === 0) {
    return <div style={{ padding: 16, color: "#4b5563" }}>No genealogy nodes in trace scope.</div>;
  }

  const byDepth = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const bucket = byDepth.get(n.depth) ?? [];
    bucket.push(n);
    byDepth.set(n.depth, bucket);
  }

  const depths = [...byDepth.keys()].sort((a, b) => a - b);
  const maxPerCol = Math.max(...depths.map((d) => (byDepth.get(d) ?? []).length), 1);
  const colWidth = 220;
  const rowHeight = 82;
  const width = Math.max(depths.length * colWidth + 60, 740);
  const height = Math.max(maxPerCol * rowHeight + 60, 280);

  const coords = new Map<string, { x: number; y: number }>();
  depths.forEach((d, colIdx) => {
    const list = byDepth.get(d) ?? [];
    const totalH = list.length * rowHeight;
    const yStart = (height - totalH) / 2 + rowHeight / 2;
    list.forEach((node, rowIdx) => {
      coords.set(node.lotId, {
        x: 95 + colIdx * colWidth,
        y: yStart + rowIdx * rowHeight,
      });
    });
  });

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 8, fontSize: 11 }}>
        {(["CONSUME", "BLEND", "SPLIT", "REPACK", "REWORK"] as const).map((t) => (
          <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span
              style={{
                width: 14,
                height: 3,
                background: EDGE_COLOR[t],
                display: "inline-block",
              }}
            />
            <strong>{t}</strong>
          </span>
        ))}
      </div>
      <div className="graph-wrap">
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <defs>
            {(["CONSUME", "BLEND", "SPLIT", "REPACK", "REWORK"] as const).map((t) => (
              <marker
                key={t}
                id={`arrow-${t}`}
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L0,6 L7,3 z" fill={EDGE_COLOR[t]} />
              </marker>
            ))}
          </defs>

          {edges.map((e) => {
            const from = coords.get(e.fromLotId);
            const to = coords.get(e.toLotId);
            if (!from || !to) return null;
            const isRework = e.edgeType === "REWORK" || to.x <= from.x;
            const x1 = from.x + 74;
            const y1 = from.y;
            const x2 = to.x - 74;
            const y2 = to.y;
            const path = isRework
              ? `M ${from.x} ${from.y - 24} C ${from.x} ${from.y - 72}, ${to.x} ${to.y - 72}, ${to.x} ${to.y - 24}`
              : `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`;
            return (
              <g key={e.edgeId}>
                <path
                  d={path}
                  fill="none"
                  stroke={EDGE_COLOR[e.edgeType]}
                  strokeWidth={e.edgeType === "REWORK" ? 2.4 : 1.6}
                  strokeDasharray={e.edgeType === "REWORK" ? "5 3" : undefined}
                  markerEnd={`url(#arrow-${e.edgeType})`}
                />
              </g>
            );
          })}

          {nodes.map((node) => {
            const pos = coords.get(node.lotId);
            if (!pos) return null;
            const selected = selectedLotId === node.lotId;
            return (
              <g
                key={node.lotId}
                transform={`translate(${pos.x - 74}, ${pos.y - 23})`}
                onClick={() => onSelectLot(node.lotId)}
                style={{ cursor: "pointer" }}
              >
                <rect
                  width={148}
                  height={46}
                  rx={8}
                  fill={NODE_FILL[node.lotType] ?? "#f8fafc"}
                  stroke={selected ? "#0f4c81" : node.inCycle ? "#dc2626" : "#94a3b8"}
                  strokeWidth={selected ? 2.6 : node.inCycle ? 2 : 1.2}
                />
                <text x={10} y={18} fontSize={11.5} fontWeight={700} fill="#111827" fontFamily="monospace">
                  {node.lotId}
                </text>
                <text x={10} y={34} fontSize={10} fill="#4b5563">
                  {node.lotType.replace("_", " ").slice(0, 18)}
                  {node.inCycle ? " [CYCLE]" : ""}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
