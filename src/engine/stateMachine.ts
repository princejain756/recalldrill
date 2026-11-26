import { createHash, randomUUID } from "node:crypto";
import type {
  AuditEvent,
  HoldTask,
  HoldTaskStatus,
  MovementRecord,
  MovementType,
  PlantState,
  RecallClass,
  RecallRecord,
  RecallState,
  Unit,
} from "./types";
import { wrapUntrustedText } from "./units";
import { traceForward } from "./graph";
import { computeMassBalance } from "./massBalance";

const VALID_UNITS: readonly Unit[] = [
  "tablets",
  "capsules",
  "vials",
  "cases",
  "mg",
  "g",
  "kg",
  "mL",
  "L",
];

const VALID_MOVEMENT_TYPES: readonly MovementType[] = [
  "PRODUCED",
  "CONSUMED",
  "SHIPPED",
  "ON_HAND",
  "QUARANTINED",
  "DESTROYED",
  "SAMPLED",
];

const VALID_RECALL_CLASSES: readonly RecallClass[] = ["CLASS_I", "CLASS_II", "CLASS_III"];

const VALID_HOLD_STATUSES: readonly HoldTaskStatus[] = [
  "OPEN",
  "CONFIRMED_QUARANTINE",
  "RELEASED",
];

const RECALL_STATE_ORDER: readonly RecallState[] = [
  "DRAFT",
  "SCOPED",
  "HOLDS_ISSUED",
  "NOTIFIED",
  "EFFECTIVENESS_CHECK",
  "CLOSED",
];

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => canonicalizeValue(entry));
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const entry = source[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry);
      }
    }
    return sorted;
  }
  return value;
}

function canonicalJson(value: unknown): string {
  const encoded = JSON.stringify(canonicalizeValue(value));
  if (encoded === undefined) {
    throw new Error("Unable to canonicalize audit payload");
  }
  return encoded;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function computePayloadHash(details: Record<string, unknown>): string {
  return sha256(canonicalJson(details));
}

function computeEventHash(
  seq: number,
  timestamp: string,
  eventType: AuditEvent["eventType"],
  actor: string,
  payloadHash: string,
  prevHash: string,
): string {
  return sha256(
    `${seq}${timestamp}${eventType}${actor}${payloadHash}${prevHash}`,
  );
}

function requireNonEmpty(value: string, field: string): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
}

function requireKnownValue<T extends string>(
  value: T,
  allowed: readonly T[],
  field: string,
): void {
  if (!allowed.includes(value)) {
    throw new Error(`Invalid ${field}: ${String(value)}`);
  }
}

function timestampOrNow(timestamp?: string): string {
  if (timestamp === undefined) return new Date().toISOString();
  requireNonEmpty(timestamp, "timestamp");
  return timestamp;
}

function findMovementByKey(
  state: PlantState,
  idempotencyKey: string,
): MovementRecord | undefined {
  const movementId = state.idempotencyKeys[idempotencyKey];
  if (movementId === undefined) return undefined;
  const movement = state.movements.find((entry) => entry.movementId === movementId);
  if (movement === undefined) {
    throw new Error(
      `Idempotency key ${idempotencyKey} points to missing movement ${movementId}`,
    );
  }
  return movement;
}

function findRecallByKey(
  state: PlantState,
  idempotencyKey: string,
): RecallRecord | undefined {
  const recallId = state.idempotencyKeys[idempotencyKey];
  if (recallId === undefined) return undefined;
  const recall = state.recalls[recallId];
  if (recall === undefined) {
    throw new Error(`Idempotency key ${idempotencyKey} points to missing recall ${recallId}`);
  }
  return recall;
}

function collectAffectedLotIds(state: PlantState, rootLotId: string): string[] {
  const traced = traceForward(state, rootLotId);
  const seen = new Set<string>();
  const affected: string[] = [];
  for (const lotId of [rootLotId, ...traced.affectedLots.map((node) => node.lotId)]) {
    if (!seen.has(lotId)) {
      seen.add(lotId);
      affected.push(lotId);
    }
  }
  return affected;
}

function buildHoldTasks(
  state: PlantState,
  recallId: string,
  affectedLotIds: readonly string[],
  createdAt: string,
): HoldTask[] {
  const affected = new Set(affectedLotIds);
  const seen = new Set<string>();
  const tasks: HoldTask[] = [];

  for (const movement of state.movements) {
    if (!affected.has(movement.lotId)) continue;
    if (movement.movementType !== "SHIPPED" && movement.movementType !== "ON_HAND") {
      continue;
    }

    const location = movement.location.trim() || "Plant / Unlocated";
    const key = `${movement.lotId}\u0000${location}`;
    if (seen.has(key)) continue;
    seen.add(key);

    tasks.push({
      taskId: randomUUID(),
      recallId,
      lotId: movement.lotId,
      location,
      consignee: movement.consignee,
      status: "OPEN",
      updatedAt: createdAt,
    });
  }

  return tasks;
}

function ensureHoldTasks(
  state: PlantState,
  recall: RecallRecord,
  updatedAt: string,
): void {
  if (recall.holdTasks.length > 0) return;
  recall.holdTasks = buildHoldTasks(state, recall.recallId, recall.affectedLotIds, updatedAt);
}

function markAffectedLots(
  state: PlantState,
  rootLotId: string,
  affectedLotIds: readonly string[],
): void {
  for (const lotId of affectedLotIds) {
    const lot = state.lots[lotId];
    if (lot === undefined) continue;
    lot.status = lotId === rootLotId ? "RECALLED" : "QUARANTINED";
  }
}

function formatQuantity(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function openTaskReason(count: number): string {
  return count === 1
    ? "1 hold task remains OPEN"
    : `${count} hold tasks remain OPEN`;
}

export function appendAuditEvent(
  state: PlantState,
  eventType: AuditEvent["eventType"],
  actor: string,
  details: Record<string, unknown>,
  timestamp?: string,
): AuditEvent {
  const seq = state.auditEvents.length + 1;
  const eventTimestamp = timestampOrNow(timestamp);
  const payloadHash = computePayloadHash(details);
  const prevHash =
    state.auditEvents.length === 0
      ? "GENESIS"
      : state.auditEvents[state.auditEvents.length - 1].eventHash;
  const eventHash = computeEventHash(
    seq,
    eventTimestamp,
    eventType,
    actor,
    payloadHash,
    prevHash,
  );

  const event: AuditEvent = {
    seq,
    timestamp: eventTimestamp,
    eventType,
    actor,
    payloadHash,
    prevHash,
    eventHash,
    details,
  };

  state.auditEvents.push(event);
  return event;
}

export function verifyAuditChain(events: AuditEvent[]): {
  valid: boolean;
  brokenAtSeq?: number;
} {
  let previousHash = "GENESIS";

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    const expectedSeq = index + 1;

    if (event.seq !== expectedSeq || event.prevHash !== previousHash) {
      return { valid: false, brokenAtSeq: event.seq };
    }

    const expectedPayloadHash = computePayloadHash(event.details);
    if (event.payloadHash !== expectedPayloadHash) {
      return { valid: false, brokenAtSeq: event.seq };
    }

    const expectedEventHash = computeEventHash(
      event.seq,
      event.timestamp,
      event.eventType,
      event.actor,
      expectedPayloadHash,
      event.prevHash,
    );
    if (event.eventHash !== expectedEventHash) {
      return { valid: false, brokenAtSeq: event.seq };
    }

    previousHash = event.eventHash;
  }

  return { valid: true };
}

export function recordMovement(
  state: PlantState,
  input: Omit<MovementRecord, "movementId" | "timestamp"> & { timestamp?: string },
  actor = "system",
): { state: PlantState; movement: MovementRecord; deduplicated: boolean } {
  if (state.lots[input.lotId] === undefined) {
    throw new Error(`Lot not found: ${input.lotId}`);
  }
  if (!Number.isFinite(input.quantity) || input.quantity < 0) {
    throw new Error(`Invalid movement quantity: ${String(input.quantity)}`);
  }
  requireKnownValue(input.unit, VALID_UNITS, "movement unit");
  requireKnownValue(input.movementType, VALID_MOVEMENT_TYPES, "movement type");
  requireNonEmpty(input.location, "location");

  if (input.clientRequestId !== undefined && input.clientRequestId !== "") {
    const existing = findMovementByKey(state, `mov:${input.clientRequestId}`);
    if (existing !== undefined) {
      return { state, movement: existing, deduplicated: true };
    }
  }

  const movement: MovementRecord = {
    movementId: randomUUID(),
    clientRequestId: input.clientRequestId,
    lotId: input.lotId,
    movementType: input.movementType,
    quantity: input.quantity,
    unit: input.unit,
    location: input.location,
    timestamp: timestampOrNow(input.timestamp),
  };

  if (input.consignee !== undefined) movement.consignee = input.consignee;
  if (input.shipmentId !== undefined) movement.shipmentId = input.shipmentId;
  if (input.note !== undefined) movement.note = input.note;

  state.movements.push(movement);

  if (input.clientRequestId !== undefined && input.clientRequestId !== "") {
    state.idempotencyKeys[`mov:${input.clientRequestId}`] = movement.movementId;
  }

  const wrappedNote = wrapUntrustedText("movement_note", input.note);
  const details: Record<string, unknown> = {
    movementId: movement.movementId,
    lotId: movement.lotId,
    movementType: movement.movementType,
    quantity: movement.quantity,
    unit: movement.unit,
    location: movement.location,
    timestamp: movement.timestamp,
    injectionFlags: wrappedNote?.injectionFlags ?? [],
  };
  if (movement.clientRequestId !== undefined) {
    details.clientRequestId = movement.clientRequestId;
  }
  if (movement.consignee !== undefined) details.consignee = movement.consignee;
  if (movement.shipmentId !== undefined) details.shipmentId = movement.shipmentId;
  if (movement.note !== undefined) {
    details.note = movement.note;
    details.untrustedNote = wrappedNote;
  }

  appendAuditEvent(state, "MOVEMENT_RECORDED", actor, details);
  return { state, movement, deduplicated: false };
}

export function openRecall(
  state: PlantState,
  input: {
    rootLotId: string;
    recallClass: RecallClass;
    reason: string;
    clientRequestId?: string;
    closureThresholdPct?: number;
    actor?: string;
  },
): { state: PlantState; recall: RecallRecord; deduplicated: boolean } {
  if (input.clientRequestId !== undefined && input.clientRequestId !== "") {
    const existing = findRecallByKey(state, `rec:${input.clientRequestId}`);
    if (existing !== undefined) {
      return { state, recall: existing, deduplicated: true };
    }
  }

  if (state.lots[input.rootLotId] === undefined) {
    throw new Error(`Lot not found: ${input.rootLotId}`);
  }
  requireKnownValue(input.recallClass, VALID_RECALL_CLASSES, "recall class");
  requireNonEmpty(input.reason, "reason");

  const closureThresholdPct = input.closureThresholdPct ?? 99.5;
  if (
    !Number.isFinite(closureThresholdPct) ||
    closureThresholdPct < 0 ||
    closureThresholdPct > 100
  ) {
    throw new Error(`Invalid closureThresholdPct: ${String(closureThresholdPct)}`);
  }

  const trace = traceForward(state, input.rootLotId);
  const affectedLotIds = collectAffectedLotIds(state, input.rootLotId);
  const recallId = randomUUID();
  const createdAt = new Date().toISOString();
  const actor = input.actor ?? "qa-operator";
  const holdTasks = buildHoldTasks(state, recallId, affectedLotIds, createdAt);

  const recall: RecallRecord = {
    recallId,
    clientRequestId: input.clientRequestId,
    rootLotId: input.rootLotId,
    recallClass: input.recallClass,
    reason: input.reason,
    state: "HOLDS_ISSUED",
    closureThresholdPct,
    affectedLotIds,
    cyclePaths: trace.cyclePaths,
    holdTasks,
    createdAt,
    updatedAt: createdAt,
  };

  state.recalls[recallId] = recall;
  if (input.clientRequestId !== undefined && input.clientRequestId !== "") {
    state.idempotencyKeys[`rec:${input.clientRequestId}`] = recallId;
  }
  markAffectedLots(state, input.rootLotId, affectedLotIds);

  const wrappedReason = wrapUntrustedText("recall_reason", input.reason);
  appendAuditEvent(state, "RECALL_OPENED", actor, {
    recallId,
    rootLotId: input.rootLotId,
    recallClass: input.recallClass,
    state: recall.state,
    closureThresholdPct,
    affectedLotCount: affectedLotIds.length,
    holdTaskCount: holdTasks.length,
    cyclePathCount: trace.cyclePaths.length,
    reason: input.reason,
    reasonInjectionFlags: wrappedReason?.injectionFlags ?? [],
  });

  return { state, recall, deduplicated: false };
}

export function updateHoldTask(
  state: PlantState,
  recallId: string,
  taskId: string,
  status: HoldTaskStatus,
  actor = "qa-operator",
): { state: PlantState; task: HoldTask } {
  const recall = state.recalls[recallId];
  if (recall === undefined) {
    throw new Error(`Recall not found: ${recallId}`);
  }
  requireKnownValue(status, VALID_HOLD_STATUSES, "hold task status");

  const task = recall.holdTasks.find((entry) => entry.taskId === taskId);
  if (task === undefined) {
    throw new Error(`Hold task not found: ${taskId}`);
  }

  const previousStatus = task.status;
  const updatedAt = new Date().toISOString();
  task.status = status;
  task.updatedAt = updatedAt;
  recall.updatedAt = updatedAt;

  appendAuditEvent(state, "HOLD_UPDATED", actor, {
    recallId,
    taskId,
    lotId: task.lotId,
    location: task.location,
    previousStatus,
    status,
    updatedAt,
  });

  return { state, task };
}

export function advanceRecallState(
  state: PlantState,
  recallId: string,
  targetState: RecallState,
  opts?: {
    actor?: string;
    signedDeviationBy?: string;
    signedDeviationReason?: string;
    untrustedInstructionText?: string;
  },
): { allowed: boolean; recall: RecallRecord; blockReasons: string[] } {
  const recall = state.recalls[recallId];
  if (recall === undefined) {
    throw new Error(`Recall not found: ${recallId}`);
  }

  const actor = opts?.actor ?? "qa-operator";
  const wrappedInstruction = wrapUntrustedText(
    "untrusted_input",
    opts?.untrustedInstructionText,
  );

  if (wrappedInstruction !== undefined && wrappedInstruction.injectionFlags.length > 0) {
    appendAuditEvent(state, "SECURITY_GUARD_REFUSED", actor, {
      recallId,
      fromState: recall.state,
      attemptedTargetState: targetState,
      source: wrappedInstruction.source,
      untrustedText: wrappedInstruction.text,
      injectionFlags: wrappedInstruction.injectionFlags,
    });
    return {
      allowed: false,
      recall,
      blockReasons: [
        `SECURITY_GUARD_REFUSED: untrusted supplier/external note attempted state override (${wrappedInstruction.injectionFlags.join(",")})`,
      ],
    };
  }

  requireKnownValue(targetState, RECALL_STATE_ORDER, "recall state");

  const blockReasons: string[] = [];
  let massBalance: ReturnType<typeof computeMassBalance> | undefined;

  if (targetState === "CLOSED") {
    massBalance = computeMassBalance(
      state,
      recall.affectedLotIds,
      recall.recallId,
      recall.closureThresholdPct,
    );

    const hasSignedDeviation = Boolean(
      opts?.signedDeviationBy && opts?.signedDeviationReason,
    );
    if (!massBalance.canCloseOnMath && !hasSignedDeviation) {
      blockReasons.push(
        `Mass balance ${massBalance.overallAccountedPct.toFixed(2)}% is below required ${recall.closureThresholdPct}% threshold (${formatQuantity(Math.abs(massBalance.totalUnaccountedBase))} ${massBalance.primaryBaseUnit} unaccounted)`,
      );
    }

    const openTasks = recall.holdTasks.filter((task) => task.status === "OPEN").length;
    if (openTasks > 0) {
      blockReasons.push(openTaskReason(openTasks));
    }

    if (blockReasons.length > 0) {
      appendAuditEvent(state, "CLOSURE_BLOCKED", actor, {
        recallId,
        fromState: recall.state,
        attemptedTargetState: targetState,
        blockReasons,
        closureThresholdPct: recall.closureThresholdPct,
        overallAccountedPct: massBalance.overallAccountedPct,
        canCloseOnMath: massBalance.canCloseOnMath,
        openHoldTaskCount: openTasks,
      });
      return { allowed: false, recall, blockReasons };
    }
  }

  const currentIndex = RECALL_STATE_ORDER.indexOf(recall.state);
  const targetIndex = RECALL_STATE_ORDER.indexOf(targetState);
  if (targetIndex !== currentIndex + 1) {
    const expected =
      currentIndex >= 0 ? RECALL_STATE_ORDER[currentIndex + 1] ?? "none" : "none";
    return {
      allowed: false,
      recall,
      blockReasons: [
        `Invalid recall transition ${recall.state} -> ${targetState}; expected next state ${expected}`,
      ],
    };
  }

  const fromState = recall.state;
  const updatedAt = new Date().toISOString();
  recall.state = targetState;
  recall.updatedAt = updatedAt;

  if (targetState === "SCOPED" || targetState === "HOLDS_ISSUED") {
    ensureHoldTasks(state, recall, updatedAt);
  }
  if (targetState === "CLOSED" && opts?.signedDeviationBy && opts?.signedDeviationReason) {
    recall.signedDeviationBy = opts.signedDeviationBy;
    recall.signedDeviationReason = opts.signedDeviationReason;
  }

  const details: Record<string, unknown> = {
    recallId,
    fromState,
    toState: targetState,
    updatedAt,
  };
  if (massBalance !== undefined) {
    details.overallAccountedPct = massBalance.overallAccountedPct;
    details.canCloseOnMath = massBalance.canCloseOnMath;
    details.totalUnaccountedBase = massBalance.totalUnaccountedBase;
    details.primaryBaseUnit = massBalance.primaryBaseUnit;
  }
  if (opts?.signedDeviationBy && opts?.signedDeviationReason) {
    details.signedDeviationBy = opts.signedDeviationBy;
    details.signedDeviationReason = opts.signedDeviationReason;
  }

  appendAuditEvent(state, "RECALL_TRANSITIONED", actor, details);
  return { allowed: true, recall, blockReasons: [] };
}
