import { EdgeType, GenealogyEdge, LotRecord, LotType, MovementRecord, MovementType, PlantState, Unit } from "./types";
import { appendAuditEvent } from "./stateMachine";

const VALID_LOT_TYPES: readonly LotType[] = ["RAW_API", "EXCIPIENT", "PACKAGING", "INTERMEDIATE", "FINISHED_BATCH"];
const VALID_EDGE_TYPES: readonly EdgeType[] = ["CONSUME", "BLEND", "SPLIT", "REPACK", "REWORK"];
const VALID_MOVEMENT_TYPES: readonly MovementType[] = [
  "PRODUCED",
  "CONSUMED",
  "SHIPPED",
  "ON_HAND",
  "QUARANTINED",
  "DESTROYED",
  "SAMPLED",
];
const VALID_UNITS: readonly Unit[] = ["tablets", "capsules", "vials", "cases", "mg", "g", "kg", "mL", "L"];

export function parseCsvRows(csvText: string): Record<string, string>[] {
  const input = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!input) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  if (rows.length < 2) return [];

  const headers = rows[0];
  return rows.slice(1).map((cols) => {
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      record[h] = cols[idx] ?? "";
    });
    return record;
  });
}

function requireEnum<T extends string>(val: string, allowed: readonly T[], label: string, rowNum: number): T {
  if (!allowed.includes(val as T)) {
    throw new Error(`CSV row ${rowNum}: invalid ${label} "${val}"`);
  }
  return val as T;
}

function requirePositiveInt(val: string, label: string, rowNum: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`CSV row ${rowNum}: invalid ${label} "${val}"`);
  }
  return n;
}

export function importPlantFromCsv(opts: {
  facilityName: string;
  lotsCsv: string;
  edgesCsv: string;
  movementsCsv: string;
}): PlantState {
  const lotRows = parseCsvRows(opts.lotsCsv);
  if (lotRows.length === 0) {
    throw new Error("lotsCsv must contain a header and at least one lot row");
  }

  const lots: Record<string, LotRecord> = {};
  lotRows.forEach((r, idx) => {
    const rowNum = idx + 2;
    if (!r.lotId || !r.productName) {
      throw new Error(`lotsCsv row ${rowNum}: lotId and productName are required`);
    }
    const lotType = requireEnum(r.lotType, VALID_LOT_TYPES, "lotType", rowNum);
    const unit = requireEnum(r.unit, VALID_UNITS, "unit", rowNum);
    const quantityProduced = requirePositiveInt(r.quantityProduced, "quantityProduced", rowNum);
    const unitsPerCase = r.unitsPerCase ? requirePositiveInt(r.unitsPerCase, "unitsPerCase", rowNum) : 1000;
    const status = (r.status || "RELEASED") as LotRecord["status"];
    lots[r.lotId] = {
      lotId: r.lotId,
      productName: r.productName,
      lotType,
      unit,
      quantityProduced,
      unitsPerCase: unitsPerCase || 1000,
      supplierName: r.supplierName || undefined,
      supplierNote: r.supplierNote || undefined,
      createdAt: r.createdAt || new Date().toISOString(),
      status,
    };
  });

  const edgeRows = parseCsvRows(opts.edgesCsv);
  const edges: GenealogyEdge[] = edgeRows.map((r, idx) => {
    const rowNum = idx + 2;
    if (!lots[r.fromLotId] || !lots[r.toLotId]) {
      throw new Error(`edgesCsv row ${rowNum}: unknown fromLotId "${r.fromLotId}" or toLotId "${r.toLotId}"`);
    }
    return {
      edgeId: r.edgeId || `CSV-E-${idx + 1}`,
      fromLotId: r.fromLotId,
      toLotId: r.toLotId,
      edgeType: requireEnum(r.edgeType, VALID_EDGE_TYPES, "edgeType", rowNum),
      quantityTransferred: requirePositiveInt(r.quantityTransferred, "quantityTransferred", rowNum),
      unit: requireEnum(r.unit, VALID_UNITS, "unit", rowNum),
      timestamp: r.timestamp || new Date().toISOString(),
      workOrderId: r.workOrderId || `WO-CSV-${idx + 1}`,
    };
  });

  const movementRows = parseCsvRows(opts.movementsCsv);
  const movements: MovementRecord[] = movementRows.map((r, idx) => {
    const rowNum = idx + 2;
    if (!lots[r.lotId]) {
      throw new Error(`movementsCsv row ${rowNum}: unknown lotId "${r.lotId}"`);
    }
    return {
      movementId: r.movementId || `CSV-M-${idx + 1}`,
      lotId: r.lotId,
      movementType: requireEnum(r.movementType, VALID_MOVEMENT_TYPES, "movementType", rowNum),
      quantity: requirePositiveInt(r.quantity, "quantity", rowNum),
      unit: requireEnum(r.unit, VALID_UNITS, "unit", rowNum),
      location: r.location || "Plant-1",
      consignee: r.consignee || undefined,
      shipmentId: r.shipmentId || undefined,
      timestamp: r.timestamp || new Date().toISOString(),
      note: r.note || undefined,
    };
  });

  const state: PlantState = {
    seed: 0,
    facilityName: opts.facilityName.trim() || "Imported GMP Facility",
    lots,
    edges,
    movements,
    recalls: {},
    idempotencyKeys: {},
    auditEvents: [],
  };

  appendAuditEvent(state, "CSV_IMPORTED", "csv-importer", {
    facilityName: state.facilityName,
    lotCount: Object.keys(lots).length,
    edgeCount: edges.length,
    movementCount: movements.length,
  });

  return state;
}
