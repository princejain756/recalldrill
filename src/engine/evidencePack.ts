import { EvidencePack, PlantState, REGULATORY_CLAUSES } from "./types";
import { traceForward } from "./graph";
import { computeMassBalance } from "./massBalance";
import { verifyAuditChain } from "./stateMachine";

export function buildEvidencePack(state: PlantState, recallId: string): EvidencePack {
  const recall = state.recalls[recallId];
  if (!recall) {
    throw new Error(`Recall not found for evidence pack: ${recallId}`);
  }

  const forwardTrace = traceForward(state, recall.rootLotId);
  const massBalance = computeMassBalance(
    state,
    recall.affectedLotIds,
    recall.recallId,
    recall.closureThresholdPct,
  );
  const chainCheck = verifyAuditChain(state.auditEvents);
  const headHash =
    state.auditEvents.length > 0
      ? state.auditEvents[state.auditEvents.length - 1].eventHash
      : "GENESIS";

  const securityRefusals = state.auditEvents.filter(
    (e) => e.eventType === "SECURITY_GUARD_REFUSED",
  );

  const lines: string[] = [
    `# GMP Mock Recall Evidence Pack (${recall.recallId})`,
    `Generated: ${new Date().toISOString()}`,
    `Facility: ${state.facilityName} (Seed #${state.seed})`,
    `Root Lot: ${recall.rootLotId} | Class: ${recall.recallClass} | State: ${recall.state}`,
    `Reason: ${recall.reason}`,
    `Regulatory Basis: ${REGULATORY_CLAUSES.join(", ")}`,
    ``,
    `## 1. Traceability & Cycle Summary`,
    `- Trace Latency: ${forwardTrace.elapsedMs} ms`,
    `- Affected Lots: ${forwardTrace.affectedLots.length}`,
    `- Affected Shipments: ${forwardTrace.affectedShipments.length} across ${forwardTrace.consignees.length} consignees`,
    `- Detected Rework Cycles: ${forwardTrace.cyclePaths.length}`,
    ...forwardTrace.cyclePaths.map((c, idx) => `  - Cycle ${idx + 1}: ${c.join(" -> ")}`),
    ``,
    `## 2. Mass-Balance Reconciliation`,
    `- Headline: ${massBalance.headlineDiscrepancy}`,
    `- Overall Accounted: ${massBalance.overallAccountedPct}% (Closure Gate: ${massBalance.closureThresholdPct}%)`,
    `- Math Gate Passed: ${massBalance.canCloseOnMath ? "YES" : "NO"}`,
    ...massBalance.depotVariances.map(
      (v) => `- Variance: ${v.location} | Lot ${v.lotId} | ${v.displayUnaccounted} unaccounted`,
    ),
    ``,
    `## 3. Quarantine Hold Tasks (${recall.holdTasks.length})`,
    ...recall.holdTasks.slice(0, 25).map(
      (t) => `- [${t.status}] ${t.lotId} @ ${t.location}${t.consignee ? ` (${t.consignee})` : ""}`,
    ),
    ``,
    `## 4. Security & Tamper-Evident Audit Chain`,
    `- Audit Events: ${state.auditEvents.length} | Chain Valid: ${chainCheck.valid}`,
    `- Chain Head SHA-256: ${headHash}`,
    `- Prompt-Injection Guard Refusals: ${securityRefusals.length}`,
  ];

  if (recall.signedDeviationBy) {
    lines.push(
      `- Signed QA Deviation: ${recall.signedDeviationBy} (${recall.signedDeviationReason})`,
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    recall,
    forwardTrace,
    massBalance,
    regulatoryReferences: REGULATORY_CLAUSES,
    auditChainHeadHash: headHash,
    auditEventCount: state.auditEvents.length,
    markdownReport: lines.join("\n"),
  };
}
