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
  shortfallByLot?: Record<string, string>;
  onSelectLot: (lotId: string) => void;
}

const EDGE_COLOR: Record<GraphEdge["edgeType"], string> = {
  CONSUME: "#64748b",
  BLEND: "#0284c7",
  SPLIT: "#0f766e",
  REPACK: "#7c3aed",
  REWORK: "#7c3aed",
};

const NODE_FILL: Record<string, string> = {
  RAW_API: "#eff6ff",
  EXCIPIENT: "#fefce8",
  PACKAGING: "#f5f3ff",
  INTERMEDIATE: "#f0f9ff",
  FINISHED_BATCH: "#ffffff",
};

const STAGE_LABELS = ["Raw Input", "Intermediate", "Finished Batch", "Secondary Stage"];

export const GenealogyGraph: React.FC<GenealogyGraphProps> = ({
  nodes,
  edges,
  selectedLotId,
  shortfallByLot = {},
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
  const colWidth = 205;
  const rowHeight = 62;
  const headerH = 26;
  const width = Math.max(depths.length * colWidth + 44, 620);
  const height = Math.max(maxPerCol * rowHeight + headerH + 34, 240);

  const coords = new Map<string, { x: number; y: number }>();
  depths.forEach((d, colIdx) => {
    const list = byDepth.get(d) ?? [];
    const totalH = list.length * rowHeight;
    const yStart = headerH + (height - headerH - totalH) / 2 + rowHeight / 2;
    list.forEach((node, rowIdx) => {
      coords.set(node.lotId, {
        x: 96 + colIdx * colWidth,
        y: yStart + rowIdx * rowHeight,
      });
    });
  });

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 6, fontSize: 11 }}>
        {(["CONSUME", "BLEND", "SPLIT", "REPACK", "REWORK"] as const).map((t) => (
          <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span
              style={{
                width: 14,
                height: t === "REWORK" ? 0 : 2.5,
                borderTop: t === "REWORK" ? `2.5px dashed ${EDGE_COLOR[t]}` : undefined,
                background: t === "REWORK" ? undefined : EDGE_COLOR[t],
                display: "inline-block",
              }}
            />
            <strong>{t === "REWORK" ? "REWORK CYCLE" : t}</strong>
          </span>
        ))}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "#b91c1c" }}>
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: 3,
              background: "#fee2e2",
              border: "1.5px solid #dc2626",
              display: "inline-block",
            }}
          />
          <strong>Depot Shortfall</strong>
        </span>
      </div>
      <div className="graph-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: "100%", height: "auto", minWidth: Math.min(width, 540), display: "block" }}
        >
          <defs>
            {(["CONSUME", "BLEND", "SPLIT", "REPACK", "REWORK"] as const).map((t) => (
              <marker
                key={t}
                id={`arrow-${t}`}
                markerWidth="7"
                markerHeight="7"
                refX="6"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L0,6 L6,3 z" fill={EDGE_COLOR[t]} />
              </marker>
            ))}
          </defs>

          {depths.map((d, colIdx) => (
            <text
              key={`hdr-${d}`}
              x={96 + colIdx * colWidth}
              y={16}
              textAnchor="middle"
              fontSize={10}
              fontWeight={700}
              fill="#64748b"
            >
              {(STAGE_LABELS[colIdx] ?? `Stage ${d}`).toUpperCase()}
            </text>
          ))}

          {edges.map((e) => {
            const from = coords.get(e.fromLotId);
            const to = coords.get(e.toLotId);
            if (!from || !to) return null;
            const isRework = e.edgeType === "REWORK" || to.x <= from.x;
            const x1 = from.x + 76;
            const y1 = from.y;
            const x2 = to.x - 76;
            const y2 = to.y;
            const path = isRework
              ? `M ${from.x} ${from.y - 22} C ${from.x} ${from.y - 62}, ${to.x} ${to.y - 62}, ${to.x} ${to.y - 22}`
              : `M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`;
            return (
              <g key={e.edgeId}>
                <title>
                  {e.fromLotId} -&gt; {e.toLotId} ({e.edgeType}, {e.quantityTransferred} {e.unit})
                </title>
                <path
                  d={path}
                  fill="none"
                  stroke={EDGE_COLOR[e.edgeType]}
                  strokeWidth={e.edgeType === "REWORK" ? 2.2 : 1.5}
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
            const shortfallText = shortfallByLot[node.lotId];
            const hasShortfall = Boolean(shortfallText);
            const fill = hasShortfall
              ? "#fee2e2"
              : NODE_FILL[node.lotType] ?? "#ffffff";
            const stroke = hasShortfall
              ? "#dc2626"
              : selected
                ? "#0f4c81"
                : node.inCycle
                  ? "#7c3aed"
                  : "#cbd5e1";
            const strokeWidth = hasShortfall || selected ? 2.2 : node.inCycle ? 1.8 : 1.2;
            const strokeDasharray = !hasShortfall && node.inCycle ? "4 2" : undefined;

            return (
              <g
                key={node.lotId}
                transform={`translate(${pos.x - 76}, ${pos.y - 22})`}
                onClick={() => onSelectLot(node.lotId)}
                style={{ cursor: "pointer" }}
              >
                <title>
                  {node.lotId}: {node.productName} ({node.lotType})
                  {shortfallText ? ` | SHORTFALL: ${shortfallText}` : ""}
                </title>
                <rect
                  width={152}
                  height={44}
                  rx={7}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={strokeDasharray}
                />
                {!hasShortfall && node.lotType === "FINISHED_BATCH" && (
                  <rect x={0} y={4} width={4} height={36} rx={2} fill="#10b981" />
                )}
                <text x={10} y={17} fontSize={11.5} fontWeight={700} fill="#111827" fontFamily="monospace">
                  {node.lotId}
                </text>
                <text
                  x={10}
                  y={33}
                  fontSize={9.5}
                  fontWeight={hasShortfall || node.inCycle ? 700 : 500}
                  fill={hasShortfall ? "#b91c1c" : node.inCycle ? "#6d28d9" : "#4b5563"}
                >
                  {hasShortfall
                    ? shortfallText.slice(0, 22)
                    : `${node.lotType.replace("_", " ").slice(0, 14)}${node.inCycle ? " [REWORK]" : ""}`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
