import {
  LocationVariance,
  LotMassBalance,
  LotRecord,
  MassBalanceResult,
  MovementRecord,
  MovementType,
  PlantState,
  Unit,
  UnitFamily,
} from "./types";
import { formatBaseQuantity, getBaseUnitLabel, getUnitFamily, toBaseInteger } from "./units";

const DEFAULT_LOCATION = "Plant / Unlocated";

function sumMovements(movements: readonly MovementRecord[], lot: LotRecord, type: MovementType): number {
  let total = 0;
  for (const movement of movements) {
    if (movement.movementType !== type) continue;
    total += toBaseInteger(movement.quantity, movement.unit, lot.unitsPerCase);
  }
  return total;
}

function displayUnitFor(baseUnitLabel: string): Unit {
  return baseUnitLabel as Unit;
}

function isConfirmed(movement: MovementRecord): boolean {
  return /confirmed/i.test(movement.note ?? "") || /confirmed/i.test(movement.location);
}

function pickDepotLocation(lot: LotRecord, movements: readonly MovementRecord[]): string {
  const shortfall = movements.filter((movement) => /shortfall/i.test(movement.note ?? ""));
  if (shortfall.length > 0) {
    const latest = shortfall[shortfall.length - 1];
    if (/depot\s*b/i.test(latest.note ?? "")) {
      const named = movements.find((movement) => /depot\s*b/i.test(movement.location));
      if (named) return named.location;
    }
    return latest.location;
  }

  const unaccounted = movements.filter((movement) => /^unaccounted$/i.test(movement.location.trim()));
  if (unaccounted.length > 0) return unaccounted[unaccounted.length - 1].location;

  const warehouse = movements.filter(
    (movement) => /^wh-/i.test(movement.location.trim()) || /depot\s*b/i.test(movement.note ?? ""),
  );
  if (warehouse.length > 0) return warehouse[warehouse.length - 1].location;

  const unconfirmedDepot = movements.filter(
    (movement) =>
      (movement.movementType === "SHIPPED" || movement.movementType === "ON_HAND") && !isConfirmed(movement),
  );
  if (unconfirmedDepot.length > 0) return unconfirmedDepot[unconfirmedDepot.length - 1].location;

  if (lot.lotType === "FINISHED_BATCH") {
    const shipped = movements.filter((movement) => movement.movementType === "SHIPPED");
    if (shipped.length > 0) return shipped[shipped.length - 1].location;
  }

  if (movements.length > 0) return movements[movements.length - 1].location;
  return DEFAULT_LOCATION;
}

function buildLotBalance(lot: LotRecord, movements: readonly MovementRecord[]): LotMassBalance {
  const family = getUnitFamily(lot.unit);
  const baseUnit = getBaseUnitLabel(family, lot.unit);

  const producedMovementCount = movements.filter((movement) => movement.movementType === "PRODUCED").length;
  const producedBase =
    producedMovementCount > 0
      ? sumMovements(movements, lot, "PRODUCED")
      : toBaseInteger(lot.quantityProduced, lot.unit, lot.unitsPerCase);

  const consumedBase = sumMovements(movements, lot, "CONSUMED");
  const shippedBase = sumMovements(movements, lot, "SHIPPED");
  const onHandBase = sumMovements(movements, lot, "ON_HAND");
  const quarantinedBase = sumMovements(movements, lot, "QUARANTINED");
  const destroyedBase = sumMovements(movements, lot, "DESTROYED");
  const sampledBase = sumMovements(movements, lot, "SAMPLED");

  const totalAccountedBase =
    consumedBase + shippedBase + onHandBase + quarantinedBase + destroyedBase + sampledBase;
  const varianceBase = producedBase - totalAccountedBase;
  const accountedPct =
    producedBase === 0 ? 100 : Number(((totalAccountedBase / producedBase) * 100).toFixed(2));

  return {
    lotId: lot.lotId,
    productName: lot.productName,
    baseUnit,
    displayUnit: lot.unit,
    producedBase,
    consumedBase,
    shippedBase,
    onHandBase,
    quarantinedBase,
    destroyedBase,
    sampledBase,
    totalAccountedBase,
    varianceBase,
    accountedPct,
    status: Math.abs(varianceBase) === 0 ? "RECONCILED" : "VARIANCE_DETECTED",
  };
}

function buildDepotVariance(
  lot: LotRecord,
  balance: LotMassBalance,
  movements: readonly MovementRecord[],
): LocationVariance {
  return {
    location: pickDepotLocation(lot, movements),
    lotId: lot.lotId,
    unit: lot.unit,
    expectedBase: balance.producedBase,
    accountedBase: balance.totalAccountedBase,
    unaccountedBase: balance.varianceBase,
    displayUnaccounted: formatBaseQuantity(balance.varianceBase, lot.unit, lot.unitsPerCase),
  };
}

function pickPrimaryFamily(lots: readonly LotRecord[]): UnitFamily {
  if (lots.some((lot) => getUnitFamily(lot.unit) === "COUNT")) return "COUNT";
  return getUnitFamily(lots[0].unit);
}

function pickPrimaryBaseUnit(lots: readonly LotRecord[], family: UnitFamily): string {
  const representative = lots.find((lot) => getUnitFamily(lot.unit) === family) ?? lots[0];
  return getBaseUnitLabel(family, representative.unit);
}

function buildHeadline(
  lotBalances: readonly LotMassBalance[],
  depotVariances: readonly LocationVariance[],
  totalUnaccountedBase: number,
  primaryBaseUnit: string,
): string {
  const allReconciled = lotBalances.every((balance) => balance.status === "RECONCILED");
  if (allReconciled && totalUnaccountedBase === 0) {
    return "100.00% mass balance reconciled across all scoped lots";
  }

  const top = depotVariances[0];
  if (top && top.unaccountedBase > 0) {
    return `${top.displayUnaccounted} unaccounted at ${top.location} (lot ${top.lotId})`;
  }

  if (totalUnaccountedBase > 0) {
    const display = formatBaseQuantity(totalUnaccountedBase, displayUnitFor(primaryBaseUnit));
    return `${display} unaccounted across scoped lots`;
  }

  const overAccounted = lotBalances
    .filter((balance) => balance.varianceBase < 0)
    .reduce((total, balance) => total + Math.abs(balance.varianceBase), 0);
  return `${formatBaseQuantity(overAccounted, displayUnitFor(primaryBaseUnit))} over-accounted across scoped lots`;
}

export function computeMassBalance(
  state: PlantState,
  scopeLotIds: string[],
  scopeId: string,
  closureThresholdPct = 99.5,
): MassBalanceResult {
  const startedAt = Date.now();
  const dedupedLotIds = Array.from(new Set(scopeLotIds));

  const movementsByLot = new Map<string, MovementRecord[]>();
  for (const movement of state.movements) {
    const bucket = movementsByLot.get(movement.lotId);
    if (bucket) bucket.push(movement);
    else movementsByLot.set(movement.lotId, [movement]);
  }

  const scopedLots: LotRecord[] = [];
  const lotBalances: LotMassBalance[] = [];
  const depotVariances: LocationVariance[] = [];

  for (const lotId of dedupedLotIds) {
    const lot = state.lots[lotId];
    if (!lot) throw new Error(`Unknown lotId in mass balance scope: ${lotId}`);
    scopedLots.push(lot);

    const movements = movementsByLot.get(lotId) ?? [];
    const balance = buildLotBalance(lot, movements);
    lotBalances.push(balance);

    if (balance.varianceBase > 0) {
      depotVariances.push(buildDepotVariance(lot, balance, movements));
    }
  }

  const primaryFamily = pickPrimaryFamily(scopedLots);
  const primaryBaseUnit = pickPrimaryBaseUnit(scopedLots, primaryFamily);

  let totalProducedBase = 0;
  let totalAccountedBase = 0;
  let totalUnaccountedBase = 0;

  for (const balance of lotBalances) {
    if (getUnitFamily(balance.displayUnit) !== primaryFamily) continue;
    totalProducedBase += balance.producedBase;
    totalAccountedBase += balance.totalAccountedBase;
    if (balance.varianceBase > 0) totalUnaccountedBase += balance.varianceBase;
  }

  const overallAccountedPct =
    totalProducedBase === 0 ? 100 : Number(((totalAccountedBase / totalProducedBase) * 100).toFixed(2));
  const canCloseOnMath = overallAccountedPct >= closureThresholdPct;

  const isPrimary = (variance: LocationVariance) => getUnitFamily(variance.unit) === primaryFamily;
  depotVariances.sort((a, b) => {
    if (isPrimary(a) !== isPrimary(b)) return isPrimary(a) ? -1 : 1;
    return b.unaccountedBase - a.unaccountedBase;
  });

  return {
    scopeId,
    elapsedMs: Date.now() - startedAt,
    closureThresholdPct,
    canCloseOnMath,
    overallAccountedPct,
    totalProducedBase,
    totalAccountedBase,
    totalUnaccountedBase,
    primaryBaseUnit,
    lotBalances,
    depotVariances,
    headlineDiscrepancy: buildHeadline(lotBalances, depotVariances, totalUnaccountedBase, primaryBaseUnit),
  };
}
