export type Unit =
  | "tablets"
  | "capsules"
  | "vials"
  | "cases"
  | "mg"
  | "g"
  | "kg"
  | "mL"
  | "L";

export type UnitFamily = "COUNT" | "MASS" | "VOLUME";

export type LotType =
  | "RAW_API"
  | "EXCIPIENT"
  | "PACKAGING"
  | "INTERMEDIATE"
  | "FINISHED_BATCH";

export type EdgeType = "CONSUME" | "BLEND" | "SPLIT" | "REPACK" | "REWORK";

export type MovementType =
  | "PRODUCED"
  | "CONSUMED"
  | "SHIPPED"
  | "ON_HAND"
  | "QUARANTINED"
  | "DESTROYED"
  | "SAMPLED";

export type RecallClass = "CLASS_I" | "CLASS_II" | "CLASS_III";

export type RecallState =
  | "DRAFT"
  | "SCOPED"
  | "HOLDS_ISSUED"
  | "NOTIFIED"
  | "EFFECTIVENESS_CHECK"
  | "CLOSED";

export type HoldTaskStatus = "OPEN" | "CONFIRMED_QUARANTINE" | "RELEASED";

export const REGULATORY_CLAUSES = [
  "FDA 21 CFR § 211.150(b)",
  "FDA 21 CFR § 211.196",
  "FDA 21 CFR § 211.188",
  "FDA 21 CFR Part 7",
  "EU GMP Chapter 8",
] as const;

export interface UntrustedTextField {
  untrustedDataOnly: true;
  source: string;
  text: string;
  injectionFlags: string[];
}

export interface LotRecord {
  lotId: string;
  productName: string;
  lotType: LotType;
  unit: Unit;
  quantityProduced: number;
  unitsPerCase: number;
  supplierName?: string;
  supplierNote?: string;
  createdAt: string;
  status: "RELEASED" | "QUARANTINED" | "RECALLED";
}

export interface GenealogyEdge {
  edgeId: string;
  fromLotId: string;
  toLotId: string;
  edgeType: EdgeType;
  quantityTransferred: number;
  unit: Unit;
  timestamp: string;
  workOrderId: string;
}

export interface MovementRecord {
  movementId: string;
  clientRequestId?: string;
  lotId: string;
  movementType: MovementType;
  quantity: number;
  unit: Unit;
  location: string;
  consignee?: string;
  shipmentId?: string;
  timestamp: string;
  note?: string;
}

export interface HoldTask {
  taskId: string;
  recallId: string;
  lotId: string;
  location: string;
  consignee?: string;
  jiraIssueKey?: string;
  status: HoldTaskStatus;
  updatedAt: string;
}

export interface RecallRecord {
  recallId: string;
  clientRequestId?: string;
  rootLotId: string;
  recallClass: RecallClass;
  reason: string;
  state: RecallState;
  closureThresholdPct: number;
  signedDeviationBy?: string;
  signedDeviationReason?: string;
  affectedLotIds: string[];
  cyclePaths: string[][];
  holdTasks: HoldTask[];
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  seq: number;
  timestamp: string;
  eventType:
    | "PLANT_SEEDED"
    | "CSV_IMPORTED"
    | "MOVEMENT_RECORDED"
    | "RECALL_OPENED"
    | "RECALL_TRANSITIONED"
    | "HOLD_UPDATED"
    | "CLOSURE_BLOCKED"
    | "SECURITY_GUARD_REFUSED";
  actor: string;
  payloadHash: string;
  prevHash: string;
  eventHash: string;
  details: Record<string, unknown>;
}

export interface PlantState {
  seed: number;
  facilityName: string;
  lots: Record<string, LotRecord>;
  edges: GenealogyEdge[];
  movements: MovementRecord[];
  recalls: Record<string, RecallRecord>;
  idempotencyKeys: Record<string, string>;
  auditEvents: AuditEvent[];
}

export interface ForwardTraceNode {
  lotId: string;
  productName: string;
  lotType: LotType;
  depth: number;
  viaEdgeTypes: EdgeType[];
  inCycle: boolean;
  supplierNote?: UntrustedTextField;
}

export interface ForwardTraceResult {
  rootLotId: string;
  elapsedMs: number;
  affectedLots: ForwardTraceNode[];
  affectedEdges: GenealogyEdge[];
  cyclePaths: string[][];
  affectedShipments: MovementRecord[];
  consignees: string[];
  depots: string[];
  shortestChains: Record<string, string[]>;
  untrustedNotesDetected: UntrustedTextField[];
}

export interface BackwardCandidate {
  ancestorLotId: string;
  productName: string;
  lotType: LotType;
  coveredComplaintLots: string[];
  coverageRatio: number;
  minDepth: number;
  score: number;
  supplierName?: string;
  supplierNote?: UntrustedTextField;
}

export interface BackwardTraceResult {
  complaintLotIds: string[];
  elapsedMs: number;
  sharedAncestors: BackwardCandidate[];
  allRankedCandidates: BackwardCandidate[];
}

export interface LocationVariance {
  location: string;
  lotId: string;
  unit: Unit;
  expectedBase: number;
  accountedBase: number;
  unaccountedBase: number;
  displayUnaccounted: string;
}

export interface LotMassBalance {
  lotId: string;
  productName: string;
  baseUnit: string;
  displayUnit: Unit;
  producedBase: number;
  consumedBase: number;
  shippedBase: number;
  onHandBase: number;
  quarantinedBase: number;
  destroyedBase: number;
  sampledBase: number;
  totalAccountedBase: number;
  varianceBase: number;
  accountedPct: number;
  status: "RECONCILED" | "VARIANCE_DETECTED";
}

export interface MassBalanceResult {
  scopeId: string;
  elapsedMs: number;
  closureThresholdPct: number;
  canCloseOnMath: boolean;
  overallAccountedPct: number;
  totalProducedBase: number;
  totalAccountedBase: number;
  totalUnaccountedBase: number;
  primaryBaseUnit: string;
  lotBalances: LotMassBalance[];
  depotVariances: LocationVariance[];
  headlineDiscrepancy: string;
}

export interface EvidencePack {
  generatedAt: string;
  recall: RecallRecord;
  forwardTrace: ForwardTraceResult;
  massBalance: MassBalanceResult;
  regulatoryReferences: readonly string[];
  auditChainHeadHash: string;
  auditEventCount: number;
  markdownReport: string;
}
