import {
  BackwardCandidate,
  BackwardTraceResult,
  EdgeType,
  ForwardTraceNode,
  ForwardTraceResult,
  GenealogyEdge,
  LotType,
  PlantState,
  UntrustedTextField,
} from "./types";
import { wrapUntrustedText } from "./units";

const LOT_TYPE_PRIORITY: Record<LotType, number> = {
  RAW_API: 5,
  EXCIPIENT: 4,
  PACKAGING: 3,
  INTERMEDIATE: 2,
  FINISHED_BATCH: 1,
};

function pushUnique<T>(arr: T[], item: T): void {
  if (!arr.includes(item)) arr.push(item);
}

/**
 * Walks directed genealogy (`CONSUME`, `BLEND`, `SPLIT`, `REPACK`, `REWORK`) from `rootLotId`,
 * terminating safely on cycles while recording all cycle paths and shortest chains.
 */
export function traceForward(state: PlantState, rootLotId: string): ForwardTraceResult {
  const startedAt = performance.now();
  if (!state.lots[rootLotId]) {
    throw new Error(`Unknown rootLotId for forward trace: ${rootLotId}`);
  }

  const outEdges = new Map<string, GenealogyEdge[]>();
  for (const edge of state.edges) {
    const list = outEdges.get(edge.fromLotId);
    if (list) list.push(edge);
    else outEdges.set(edge.fromLotId, [edge]);
  }

  const depthMap = new Map<string, number>([[rootLotId, 0]]);
  const viaMap = new Map<string, EdgeType[]>([[rootLotId, []]]);
  const shortestChains: Record<string, string[]> = { [rootLotId]: [rootLotId] };
  const affectedEdges: GenealogyEdge[] = [];
  const seenEdgeIds = new Set<string>();

  const queue: string[] = [rootLotId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentDepth = depthMap.get(current)!;
    for (const edge of outEdges.get(current) ?? []) {
      if (!seenEdgeIds.has(edge.edgeId)) {
        seenEdgeIds.add(edge.edgeId);
        affectedEdges.push(edge);
      }
      const via = viaMap.get(edge.toLotId) ?? [];
      pushUnique(via, edge.edgeType);
      viaMap.set(edge.toLotId, via);

      if (!depthMap.has(edge.toLotId)) {
        depthMap.set(edge.toLotId, currentDepth + 1);
        shortestChains[edge.toLotId] = [...shortestChains[current], edge.toLotId];
        queue.push(edge.toLotId);
      }
    }
  }

  // Detect elementary directed cycles inside the reachable subgraph.
  const reachable = new Set(depthMap.keys());
  const cyclePaths: string[][] = [];
  const cycleKeys = new Set<string>();
  const cycleNodes = new Set<string>();

  const dfsStack: string[] = [];
  const onStack = new Set<string>();
  const visitedForCycles = new Set<string>();

  function dfs(node: string): void {
    visitedForCycles.add(node);
    onStack.add(node);
    dfsStack.push(node);

    for (const edge of outEdges.get(node) ?? []) {
      if (!reachable.has(edge.toLotId)) continue;
      if (onStack.has(edge.toLotId)) {
        const idx = dfsStack.indexOf(edge.toLotId);
        const cycle = [...dfsStack.slice(idx), edge.toLotId];
        for (const member of cycle) cycleNodes.add(member);
        const minNode = cycle.slice(0, -1).reduce((a, b) => (a < b ? a : b));
        const minIdx = cycle.slice(0, -1).indexOf(minNode);
        const normalized = [
          ...cycle.slice(minIdx, -1),
          ...cycle.slice(0, minIdx),
          minNode,
        ];
        const key = normalized.join("->");
        if (!cycleKeys.has(key)) {
          cycleKeys.add(key);
          cyclePaths.push(cycle);
        }
      } else if (!visitedForCycles.has(edge.toLotId)) {
        dfs(edge.toLotId);
      }
    }

    dfsStack.pop();
    onStack.delete(node);
  }

  dfs(rootLotId);
  for (const lotId of reachable) {
    if (!visitedForCycles.has(lotId)) dfs(lotId);
  }

  const untrustedNotesDetected: UntrustedTextField[] = [];
  const affectedLots: ForwardTraceNode[] = [];
  for (const lotId of depthMap.keys()) {
    const lot = state.lots[lotId];
    if (!lot) continue;
    const wrappedSupplier = wrapUntrustedText(`lot:${lotId}:supplierNote`, lot.supplierNote);
    if (wrappedSupplier) untrustedNotesDetected.push(wrappedSupplier);
    affectedLots.push({
      lotId,
      productName: lot.productName,
      lotType: lot.lotType,
      depth: depthMap.get(lotId)!,
      viaEdgeTypes: viaMap.get(lotId) ?? [],
      inCycle: cycleNodes.has(lotId),
      supplierNote: wrappedSupplier,
    });
  }
  affectedLots.sort((a, b) => a.depth - b.depth || a.lotId.localeCompare(b.lotId));

  const affectedLotSet = new Set(affectedLots.map((n) => n.lotId));
  const affectedShipments = state.movements.filter(
    (m) => affectedLotSet.has(m.lotId) && m.movementType === "SHIPPED",
  );

  for (const mov of state.movements) {
    if (!affectedLotSet.has(mov.lotId)) continue;
    const wrappedNote = wrapUntrustedText(`movement:${mov.movementId}:note`, mov.note);
    if (wrappedNote && wrappedNote.injectionFlags.length > 0) {
      untrustedNotesDetected.push(wrappedNote);
    }
  }

  const consignees = Array.from(
    new Set(
      affectedShipments
        .map((m) => m.consignee?.trim())
        .filter((v): v is string => Boolean(v)),
    ),
  ).sort();

  const depots = Array.from(
    new Set(
      state.movements
        .filter((m) => affectedLotSet.has(m.lotId))
        .map((m) => m.location.trim())
        .filter(Boolean),
    ),
  ).sort();

  return {
    rootLotId,
    elapsedMs: Number((performance.now() - startedAt).toFixed(3)),
    affectedLots,
    affectedEdges,
    cyclePaths,
    affectedShipments,
    consignees,
    depots,
    shortestChains,
    untrustedNotesDetected,
  };
}

/**
 * Computes cycle-safe ancestor sets for each complaint lot, intersects them, and ranks
 * upstream root-cause candidates by complaint coverage, proximity, and raw-material priority.
 */
export function traceBackward(state: PlantState, complaintLotIds: string[]): BackwardTraceResult {
  const startedAt = performance.now();
  const uniqueComplaints = Array.from(new Set(complaintLotIds.map((s) => s.trim()).filter(Boolean)));
  if (uniqueComplaints.length === 0) {
    throw new Error("complaintLotIds must contain at least one lot ID");
  }
  for (const id of uniqueComplaints) {
    if (!state.lots[id]) {
      throw new Error(`Unknown complaint lotId for backward trace: ${id}`);
    }
  }

  const inEdges = new Map<string, GenealogyEdge[]>();
  for (const edge of state.edges) {
    const list = inEdges.get(edge.toLotId);
    if (list) list.push(edge);
    else inEdges.set(edge.toLotId, [edge]);
  }

  const ancestorDepthMaps = new Map<string, Map<string, number>>();
  for (const complaintId of uniqueComplaints) {
    const depths = new Map<string, number>([[complaintId, 0]]);
    const queue: string[] = [complaintId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const d = depths.get(current)!;
      for (const edge of inEdges.get(current) ?? []) {
        if (!depths.has(edge.fromLotId)) {
          depths.set(edge.fromLotId, d + 1);
          queue.push(edge.fromLotId);
        }
      }
    }
    ancestorDepthMaps.set(complaintId, depths);
  }

  const candidateCoverage = new Map<string, { complaints: string[]; minDepth: number }>();
  for (const [complaintId, depths] of ancestorDepthMaps.entries()) {
    for (const [ancestorId, depth] of depths.entries()) {
      if (depth === 0 && uniqueComplaints.length > 1) continue;
      const entry = candidateCoverage.get(ancestorId) ?? { complaints: [], minDepth: depth };
      entry.complaints.push(complaintId);
      if (depth < entry.minDepth) entry.minDepth = depth;
      candidateCoverage.set(ancestorId, entry);
    }
  }

  const allRankedCandidates: BackwardCandidate[] = [];
  for (const [ancestorLotId, info] of candidateCoverage.entries()) {
    const lot = state.lots[ancestorLotId];
    if (!lot) continue;
    const coverageRatio = Number((info.complaints.length / uniqueComplaints.length).toFixed(4));
    const priority = LOT_TYPE_PRIORITY[lot.lotType] ?? 1;
    const score = Number((coverageRatio * 100 + priority * 5 - info.minDepth * 0.5).toFixed(2));
    allRankedCandidates.push({
      ancestorLotId,
      productName: lot.productName,
      lotType: lot.lotType,
      coveredComplaintLots: info.complaints,
      coverageRatio,
      minDepth: info.minDepth,
      score,
      supplierName: lot.supplierName,
      supplierNote: wrapUntrustedText(`lot:${ancestorLotId}:supplierNote`, lot.supplierNote),
    });
  }

  allRankedCandidates.sort((a, b) => {
    if (b.coverageRatio !== a.coverageRatio) return b.coverageRatio - a.coverageRatio;
    if (LOT_TYPE_PRIORITY[b.lotType] !== LOT_TYPE_PRIORITY[a.lotType]) {
      return LOT_TYPE_PRIORITY[b.lotType] - LOT_TYPE_PRIORITY[a.lotType];
    }
    if (a.minDepth !== b.minDepth) return a.minDepth - b.minDepth;
    return a.ancestorLotId.localeCompare(b.ancestorLotId);
  });

  const sharedAncestors = allRankedCandidates.filter(
    (c) => c.coveredComplaintLots.length === uniqueComplaints.length,
  );

  return {
    complaintLotIds: uniqueComplaints,
    elapsedMs: Number((performance.now() - startedAt).toFixed(3)),
    sharedAncestors,
    allRankedCandidates,
  };
}
