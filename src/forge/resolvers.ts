import Resolver from "@forge/resolver";
import {
  advanceRecallStateService,
  getEvidencePackService,
  importCsvService,
  massBalanceService,
  openRecallService,
  seedPlantService,
  traceBackwardService,
  traceForwardService,
  updateHoldTaskService,
} from "../engine/service";
import { loadOrSeedPlantState, savePlantState } from "./storage";
import { fetchLotContextFromTeamworkGraph } from "./teamworkGraph";
import { enqueueHoldFanout } from "./triggers";
import type { PlantState } from "../engine/types";

const resolver = new Resolver();

async function buildBootstrapPayload(state: PlantState, meta: { moduleKey?: string; issueKey?: string; projectId?: string; cloudId?: string }) {
  const recalls = Object.values(state.recalls);
  const activeRecall = recalls[0] ?? null;
  const rootLotId = activeRecall?.rootLotId ?? Object.keys(state.lots)[0];
  const forwardTrace = rootLotId ? traceForwardService(state, { lotId: rootLotId }) : null;
  const massBalance = activeRecall
    ? massBalanceService(state, { recallId: activeRecall.recallId })
    : rootLotId
      ? massBalanceService(state, { lotIds: [rootLotId] })
      : null;

  const allLots = Object.values(state.lots);
  const rawLotIds = allLots
    .filter((l) => l.lotType === "RAW_API" || l.lotType === "EXCIPIENT")
    .map((l) => l.lotId);
  const batchLotIds = allLots
    .filter((l) => l.lotType === "FINISHED_BATCH")
    .map((l) => l.lotId);

  const twgContext = await fetchLotContextFromTeamworkGraph(
    forwardTrace?.affectedLots.map((n) => n.lotId) ?? [rootLotId],
    meta.projectId,
    meta.cloudId,
  );

  const headHash =
    state.auditEvents.length > 0
      ? state.auditEvents[state.auditEvents.length - 1].eventHash
      : "GENESIS";

  return {
    moduleKey: meta.moduleKey ?? "recalldrill-console",
    issueKey: meta.issueKey,
    seed: state.seed,
    facilityName: state.facilityName,
    lotIds: allLots.map((l) => l.lotId),
    rawLotIds,
    batchLotIds,
    activeRecall,
    forwardTrace,
    massBalance,
    twgContext,
    auditCount: state.auditEvents.length,
    auditHeadHash: headHash,
  };
}

resolver.define("bootstrap", async ({ payload, context }: any) => {
  const state = await loadOrSeedPlantState();
  return buildBootstrapPayload(state, {
    moduleKey: payload?.moduleKey,
    issueKey: payload?.issueKey,
    projectId: context?.extension?.project?.id,
    cloudId: context?.cloudId,
  });
});

resolver.define("runForwardTrace", async ({ payload }: any) => {
  const state = await loadOrSeedPlantState();
  const lotId = String(payload?.lotId ?? "").trim();
  const forwardTrace = traceForwardService(state, { lotId });
  const scopeLots = forwardTrace.affectedLots.map((n) => n.lotId);
  const massBalance = massBalanceService(state, { lotIds: scopeLots });
  return { forwardTrace, massBalance };
});

resolver.define("reseedPlant", async ({ payload, context }: any) => {
  const seed = Number(payload?.seed ?? 2291);
  const state = seedPlantService(Number.isFinite(seed) ? seed : 2291);
  await savePlantState(state);
  const bootstrap = await buildBootstrapPayload(state, {
    moduleKey: "recalldrill-console",
    projectId: context?.extension?.project?.id,
    cloudId: context?.cloudId,
  });
  return { bootstrap };
});

resolver.define("runBackwardTrace", async ({ payload }: any) => {
  const state = await loadOrSeedPlantState();
  const lotIds = Array.isArray(payload?.lotIds) ? payload.lotIds : [];
  return traceBackwardService(state, { lotIds });
});

resolver.define("confirmAllHolds", async ({ payload, context }: any) => {
  const state = await loadOrSeedPlantState();
  const recallId = String(payload?.recallId ?? "");
  const recall = state.recalls[recallId];
  if (!recall) throw new Error(`Recall not found: ${recallId}`);
  for (const task of recall.holdTasks) {
    if (task.status === "OPEN") {
      updateHoldTaskService(state, {
        recallId,
        taskId: task.taskId,
        status: "CONFIRMED_QUARANTINE",
        actor: "jira-qa-console",
      });
    }
  }
  await savePlantState(state);
  await enqueueHoldFanout(recallId, context?.extension?.project?.key);
  const bootstrap = await buildBootstrapPayload(state, {
    moduleKey: "recalldrill-console",
    projectId: context?.extension?.project?.id,
    cloudId: context?.cloudId,
  });
  return { bootstrap };
});

resolver.define("advanceState", async ({ payload, context }: any) => {
  const state = await loadOrSeedPlantState();
  const guardResult = advanceRecallStateService(state, {
    recallId: String(payload?.recallId ?? ""),
    targetState: payload?.targetState,
    actor: "jira-qa-console",
  });
  await savePlantState(state);
  const bootstrap = await buildBootstrapPayload(state, {
    moduleKey: "recalldrill-console",
    projectId: context?.extension?.project?.id,
    cloudId: context?.cloudId,
  });
  return { guardResult, bootstrap };
});

resolver.define("attemptClosure", async ({ payload, context }: any) => {
  const state = await loadOrSeedPlantState();
  const guardResult = advanceRecallStateService(state, {
    recallId: String(payload?.recallId ?? ""),
    targetState: "CLOSED",
    actor: "jira-qa-console",
    signedDeviationBy: payload?.signedDeviationBy,
    signedDeviationReason: payload?.signedDeviationReason,
    untrustedInstructionText: payload?.untrustedInstructionText,
  });
  await savePlantState(state);
  const bootstrap = await buildBootstrapPayload(state, {
    moduleKey: payload?.moduleKey ?? "recalldrill-console",
    issueKey: payload?.issueKey,
    projectId: context?.extension?.project?.id,
    cloudId: context?.cloudId,
  });
  return { guardResult, bootstrap };
});

resolver.define("getEvidencePack", async ({ payload }: any) => {
  const state = await loadOrSeedPlantState();
  return getEvidencePackService(state, { recallId: String(payload?.recallId ?? "") });
});

resolver.define("importCsv", async ({ payload, context }: any) => {
  const state = importCsvService({
    facilityName: String(payload?.facilityName ?? "Custom Plant"),
    lotsCsv: String(payload?.lotsCsv ?? ""),
    edgesCsv: String(payload?.edgesCsv ?? ""),
    movementsCsv: String(payload?.movementsCsv ?? ""),
  });
  const firstRaw =
    Object.values(state.lots).find((l) => l.lotType === "RAW_API")?.lotId ??
    Object.keys(state.lots)[0];
  if (firstRaw) {
    openRecallService(state, {
      rootLotId: firstRaw,
      recallClass: "CLASS_I",
      reason: `Imported CSV drill on root lot ${firstRaw}`,
      actor: "csv-importer",
    });
  }
  await savePlantState(state);
  const bootstrap = await buildBootstrapPayload(state, {
    moduleKey: "recalldrill-console",
    projectId: context?.extension?.project?.id,
    cloudId: context?.cloudId,
  });
  return { bootstrap };
});

export const resolverHandler = resolver.getDefinitions();
