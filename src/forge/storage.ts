import { kvs } from "@forge/kvs";
import type { GenealogyEdge, LotRecord, MovementRecord, PlantState } from "../engine/types";
import { createSeededPlant } from "../engine/seedPlant";
import {
  assemblePlantStateFromStorage,
  KVS_KEY_EDGES,
  KVS_KEY_LOTS,
  KVS_KEY_META,
  kvsMovementChunkKey,
  PlantMetaShard,
  splitPlantStateForStorage,
} from "./storageCodec";

/**
 * Loads the active facility state from sharded Atlassian Forge KVS keys,
 * seeding the flagship mock-recall plant (seed=2291, Lot RM-2291) on first
 * boot so judges can run a live drill immediately on an empty Jira site.
 */
export async function loadOrSeedPlantState(): Promise<PlantState> {
  const [meta, lots, edges] = await Promise.all([
    kvs.get<PlantMetaShard>(KVS_KEY_META),
    kvs.get<Record<string, LotRecord>>(KVS_KEY_LOTS),
    kvs.get<GenealogyEdge[]>(KVS_KEY_EDGES),
  ]);

  if (meta && lots && Object.keys(lots).length > 0 && Array.isArray(edges)) {
    const chunkCount = Math.max(0, Number(meta.movementChunks ?? 0));
    const chunkIndices = Array.from({ length: chunkCount }, (_, i) => i);
    const movementChunks = await Promise.all(
      chunkIndices.map((idx) =>
        kvs.get<MovementRecord[]>(kvsMovementChunkKey(idx)).then((c) => c ?? []),
      ),
    );
    return assemblePlantStateFromStorage(meta, lots, edges, movementChunks);
  }

  const seeded = createSeededPlant(2291);
  await savePlantState(seeded);
  return seeded;
}

/**
 * Persists PlantState across bounded KVS shards (meta, lots, edges, movement chunks)
 * so no individual key approaches Forge KVS's 240 KiB payload ceiling.
 */
export async function savePlantState(state: PlantState): Promise<void> {
  const sharded = splitPlantStateForStorage(state);
  const writes: Promise<unknown>[] = [
    kvs.set(KVS_KEY_META, sharded.meta),
    kvs.set(KVS_KEY_LOTS, sharded.lots),
    kvs.set(KVS_KEY_EDGES, sharded.edges),
    ...sharded.movementChunks.map((chunk, idx) =>
      kvs.set(kvsMovementChunkKey(idx), chunk),
    ),
  ];
  await Promise.all(writes);
}
