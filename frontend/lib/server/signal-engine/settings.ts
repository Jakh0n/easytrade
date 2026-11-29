/**
 * Website strategy toggles. The config file holds the defaults (`strategies.<name>.enabled`);
 * /engine stores overrides in Mongo (EngineSettings). Every live run applies them, so turning a
 * strategy off stops its NEW signals from the next cron minute. Active signals keep getting
 * trade-management updates.
 */
import { EngineSettingsModel } from "../models/EngineSettings";
import type { EngineConfig } from "./config";
import { applyStrategyToggles, isStrategy, type StrategyToggles } from "./strategy-toggles";

export { applyStrategyToggles, type StrategyToggles };

const KEY = "engine";

export async function loadStrategyToggles(): Promise<StrategyToggles> {
  const doc = await EngineSettingsModel.findOne({ key: KEY }).lean();
  return (doc?.strategies as StrategyToggles | undefined) ?? {};
}

/** Live config = file config + website toggles. */
export async function liveConfig(cfg: EngineConfig): Promise<EngineConfig> {
  return applyStrategyToggles(cfg, await loadStrategyToggles());
}

export async function setStrategyToggles(patch: StrategyToggles): Promise<StrategyToggles> {
  const current = await loadStrategyToggles();
  const next: StrategyToggles = { ...current };
  for (const [k, v] of Object.entries(patch)) if (isStrategy(k) && typeof v === "boolean") next[k] = v;
  await EngineSettingsModel.updateOne({ key: KEY }, { $set: { strategies: next, updatedAt: new Date() } }, { upsert: true });
  return next;
}
