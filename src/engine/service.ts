import {
  BackwardTraceResult,
  EvidencePack,
  ForwardTraceResult,
  HoldTaskStatus,
  MassBalanceResult,
  MovementType,
  PlantState,
  RecallClass,
  RecallRecord,
  RecallState,
  Unit,
} from "./types";
import { traceBackward, traceForward } from "./graph";
import { computeMassBalance } from "./massBalance";
import { advanceRecallState, openRecall, recordMovement, updateHoldTask } from "./stateMachine";
import { createSeededPlant } from "./seedPlant";
import { importPlantFromCsv } from "./csvImport";
import { buildEvidencePack } from "./evidencePack";

export function traceForwardService(
  state: PlantState,
  input: { lotId: string },
): ForwardTraceResult {
  return traceForward(state, input.lotId);
}

export function traceBackwardService(
  state: PlantState,
  input: { lotIds: string[] },
): BackwardTraceResult {
  return traceBackward(state, input.lotIds);
}

export function massBalanceService(
  state: PlantState,
  input: { recallId?: string; lotIds?: string[]; closureThresholdPct?: number },
): MassBalanceResult {
  if (input.recallId) {
    const recall = state.recalls[input.recallId];
    if (!recall) {
      throw new Error(`Recall not found: ${input.recallId}`);
    }
    return computeMassBalance(
      state,
      recall.affectedLotIds,
      recall.recallId,
      input.closureThresholdPct ?? recall.closureThresholdPct,
    );
  }
  const ids = input.lotIds && input.lotIds.length > 0 ? input.lotIds : [];
  if (ids.length === 0) {
    throw new Error("Either recallId or non-empty lotIds is required for massBalanceService");
  }
  return computeMassBalance(state, ids, `scope:${ids[0]}`, input.closureThresholdPct ?? 99.5);
}

export function getEvidencePackService(
  state: PlantState,
  input: { recallId: string },
): EvidencePack {
  return buildEvidencePack(state, input.recallId);
}

export function recordMovementService(
  state: PlantState,
  input: {
    clientRequestId?: string;
    lotId: string;
    movementType: MovementType;
    quantity: number;
    unit: Unit;
    location: string;
    consignee?: string;
    shipmentId?: string;
    note?: string;
    actor?: string;
  },
) {
  return recordMovement(
    state,
    {
      clientRequestId: input.clientRequestId,
      lotId: input.lotId,
      movementType: input.movementType,
      quantity: input.quantity,
      unit: input.unit,
      location: input.location,
      consignee: input.consignee,
      shipmentId: input.shipmentId,
      note: input.note,
    },
    input.actor ?? "mcp-agent",
  );
}

export function openRecallService(
  state: PlantState,
  input: {
    rootLotId: string;
    recallClass?: RecallClass;
    reason: string;
    clientRequestId?: string;
    closureThresholdPct?: number;
    actor?: string;
  },
): { state: PlantState; recall: RecallRecord; deduplicated: boolean } {
  return openRecall(state, {
    rootLotId: input.rootLotId,
    recallClass: input.recallClass ?? "CLASS_I",
    reason: input.reason,
    clientRequestId: input.clientRequestId,
    closureThresholdPct: input.closureThresholdPct,
    actor: input.actor ?? "mcp-agent",
  });
}

export function seedPlantService(seed = 2291): PlantState {
  return createSeededPlant(seed);
}

export function importCsvService(opts: {
  facilityName: string;
  lotsCsv: string;
  edgesCsv: string;
  movementsCsv: string;
}): PlantState {
  return importPlantFromCsv(opts);
}

export function updateHoldTaskService(
  state: PlantState,
  input: { recallId: string; taskId: string; status: HoldTaskStatus; actor?: string },
) {
  return updateHoldTask(state, input.recallId, input.taskId, input.status, input.actor);
}

export function advanceRecallStateService(
  state: PlantState,
  input: {
    recallId: string;
    targetState: RecallState;
    actor?: string;
    signedDeviationBy?: string;
    signedDeviationReason?: string;
    untrustedInstructionText?: string;
  },
) {
  return advanceRecallState(state, input.recallId, input.targetState, {
    actor: input.actor,
    signedDeviationBy: input.signedDeviationBy,
    signedDeviationReason: input.signedDeviationReason,
    untrustedInstructionText: input.untrustedInstructionText,
  });
}
