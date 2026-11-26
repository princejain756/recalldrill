import {
  getEvidencePackService,
  massBalanceService,
  openRecallService,
  recordMovementService,
  traceBackwardService,
  traceForwardService,
} from "../engine/service";
import { loadOrSeedPlantState, savePlantState } from "./storage";
import type { MovementType, RecallClass, Unit } from "../engine/types";

function unwrapArgs(event: any): Record<string, any> {
  if (!event || typeof event !== "object") return {};
  if (event.payload && typeof event.payload === "object") return event.payload;
  return event;
}

/**
 * Thin Forge `action` / `rovo:mcp` adapters over the exact same deterministic
 * TypeScript engine functions used by the Jira console UI.
 */
export async function traceForwardAction(event: any) {
  const args = unwrapArgs(event);
  const lotId = String(args.lotId ?? "").trim();
  if (!lotId) throw new Error("lotId is required");
  const state = await loadOrSeedPlantState();
  return traceForwardService(state, { lotId });
}

export async function traceBackwardAction(event: any) {
  const args = unwrapArgs(event);
  const rawLots = args.lotIds;
  const lotIds = Array.isArray(rawLots)
    ? rawLots.map((x) => String(x).trim()).filter(Boolean)
    : String(rawLots ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
  if (lotIds.length === 0) throw new Error("lotIds is required");
  const state = await loadOrSeedPlantState();
  return traceBackwardService(state, { lotIds });
}

export async function massBalanceAction(event: any) {
  const args = unwrapArgs(event);
  const recallId = args.recallId ? String(args.recallId).trim() : undefined;
  const lotIds = Array.isArray(args.lotIds)
    ? args.lotIds.map((x) => String(x).trim()).filter(Boolean)
    : undefined;
  const state = await loadOrSeedPlantState();
  const targetRecallId = recallId ?? (!lotIds ? Object.keys(state.recalls)[0] : undefined);
  return massBalanceService(state, { recallId: targetRecallId, lotIds });
}

export async function getEvidencePackAction(event: any) {
  const args = unwrapArgs(event);
  const state = await loadOrSeedPlantState();
  const recallId = String(args.recallId ?? Object.keys(state.recalls)[0] ?? "").trim();
  if (!recallId) throw new Error("recallId is required");
  return getEvidencePackService(state, { recallId });
}

export async function recordMovementAction(event: any) {
  const args = unwrapArgs(event);
  const state = await loadOrSeedPlantState();
  const res = recordMovementService(state, {
    clientRequestId: args.clientRequestId ? String(args.clientRequestId) : undefined,
    lotId: String(args.lotId ?? "").trim(),
    movementType: String(args.movementType ?? "QUARANTINED") as MovementType,
    quantity: Number(args.quantity ?? 0),
    unit: String(args.unit ?? "tablets") as Unit,
    location: String(args.location ?? "Plant").trim(),
    consignee: args.consignee ? String(args.consignee) : undefined,
    shipmentId: args.shipmentId ? String(args.shipmentId) : undefined,
    note: args.note ? String(args.note) : undefined,
    actor: "rovo-mcp-client",
  });
  if (!res.deduplicated) {
    await savePlantState(res.state);
  }
  return {
    deduplicated: res.deduplicated,
    movement: res.movement,
  };
}

export async function openRecallAction(event: any) {
  const args = unwrapArgs(event);
  const state = await loadOrSeedPlantState();
  const res = openRecallService(state, {
    rootLotId: String(args.rootLotId ?? "").trim(),
    recallClass: (args.recallClass ? String(args.recallClass) : "CLASS_I") as RecallClass,
    reason: String(args.reason ?? "Mock recall drill triggered via Rovo/MCP").trim(),
    clientRequestId: args.clientRequestId ? String(args.clientRequestId) : undefined,
    actor: "rovo-mcp-client",
  });
  if (!res.deduplicated) {
    await savePlantState(res.state);
  }
  return {
    deduplicated: res.deduplicated,
    recall: res.recall,
  };
}
