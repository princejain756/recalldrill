import type { GenealogyEdge, LotRecord, MovementRecord, PlantState } from "../engine/types";

export const MOVEMENT_CHUNK_SIZE = 300;
export const KVS_KEY_META = "recalldrill:v2:meta";
export const KVS_KEY_LOTS = "recalldrill:v2:lots";
export const KVS_KEY_EDGES = "recalldrill:v2:edges";

export function kvsMovementChunkKey(index: number): string {
  return `recalldrill:v2:movements:${index}`;
}

export interface PlantMetaShard {
  seed: number;
  facilityName: string;
  recalls: PlantState["recalls"];
  idempotencyKeys: PlantState["idempotencyKeys"];
  auditEvents: PlantState["auditEvents"];
  movementChunks: number;
}

export interface ShardedPlantPayload {
  meta: PlantMetaShard;
  lots: Record<string, LotRecord>;
  edges: GenealogyEdge[];
  movementChunks: MovementRecord[][];
}

/**
 * Splits PlantState into bounded KVS shards so each serialized record stays well
 * under Atlassian Forge KVS's 240 KiB per-key limit as movements and audits grow.
 */
export function splitPlantStateForStorage(state: PlantState): ShardedPlantPayload {
  const movementChunks: MovementRecord[][] = [];
  for (let i = 0; i < state.movements.length; i += MOVEMENT_CHUNK_SIZE) {
    movementChunks.push(state.movements.slice(i, i + MOVEMENT_CHUNK_SIZE));
  }
  return {
    meta: {
      seed: state.seed,
      facilityName: state.facilityName,
      recalls: state.recalls,
      idempotencyKeys: state.idempotencyKeys,
      auditEvents: state.auditEvents,
      movementChunks: movementChunks.length,
    },
    lots: state.lots,
    edges: state.edges,
    movementChunks,
  };
}

/**
 * Reassembles a complete PlantState from KVS shards.
 */
export function assemblePlantStateFromStorage(
  meta: PlantMetaShard,
  lots: Record<string, LotRecord>,
  edges: GenealogyEdge[],
  movementChunks: MovementRecord[][],
): PlantState {
  const movements: MovementRecord[] = [];
  for (const chunk of movementChunks) {
    if (Array.isArray(chunk)) {
      movements.push(...chunk);
    }
  }
  return {
    seed: meta.seed,
    facilityName: meta.facilityName,
    lots: lots ?? {},
    edges: Array.isArray(edges) ? edges : [],
    movements,
    recalls: meta.recalls ?? {},
    idempotencyKeys: meta.idempotencyKeys ?? {},
    auditEvents: Array.isArray(meta.auditEvents) ? meta.auditEvents : [],
  };
}
