import { kvs } from "@forge/kvs";
import type { PlantState } from "../engine/types";
import { createSeededPlant } from "../engine/seedPlant";

const PLANT_STATE_KEY = "recalldrill:plant_state:v1";

/**
 * Loads the active facility state from Atlassian Forge KVS, automatically
 * seeding the flagship mock-recall plant (seed=2291, Lot RM-2291) on first
 * boot so judges can run a live drill immediately on an empty Jira site.
 */
export async function loadOrSeedPlantState(): Promise<PlantState> {
  const existing = await kvs.get<PlantState>(PLANT_STATE_KEY);
  if (existing && existing.lots && Object.keys(existing.lots).length > 0) {
    return existing;
  }
  const seeded = createSeededPlant(2291);
  await kvs.set(PLANT_STATE_KEY, seeded);
  return seeded;
}

export async function savePlantState(state: PlantState): Promise<void> {
  await kvs.set(PLANT_STATE_KEY, state);
}
