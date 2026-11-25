import { rankUniverse } from "./momentum";
import { buildTargets } from "./portfolio";
import type { CrossSectionalConfig, RebalanceTargets } from "./types";

export {
  rankUniverse,
  requiredHistoryBars,
  returnVolatility,
  scoreSymbol,
} from "./momentum";
export { buildTargets } from "./portfolio";
export type {
  CrossSectionalConfig,
  ExposureMode,
  MomentumScore,
  RebalanceTargets,
  TargetPosition,
  WeightingScheme,
} from "./types";

/**
 * Defaults tuned for daily bars.
 *
 * A 30-bar lookback with the last 2 bars skipped is the middle of the range the
 * momentum literature finds robust — long enough that a single spike cannot set
 * the ranking, short enough to still be a tradeable horizon. Four positions per
 * leg on a 20-symbol universe means the book holds the clearest 20% of each tail,
 * where the spread is widest, while still spreading single-name risk. Weekly
 * rebalancing keeps turnover — and therefore fees — an order of magnitude below
 * the intraday strategies that costs already ruined.
 */
export const DEFAULT_CROSS_SECTIONAL_CONFIG: CrossSectionalConfig = {
  lookbackBars: 30,
  skipRecentBars: 2,
  volatilityBars: 30,
  positionsPerLeg: 4,
  rebalanceEveryBars: 7,
  grossLeverage: 1,
  weighting: "inverse_vol",
  exposure: "market_neutral",
  minAbsScore: 0,
  riskAdjusted: true,
};

export function resolveCrossSectionalConfig(
  overrides: Partial<CrossSectionalConfig> = {},
): CrossSectionalConfig {
  return { ...DEFAULT_CROSS_SECTIONAL_CONFIG, ...overrides };
}

/**
 * One rebalance decision: score every symbol whose history reaches this point,
 * rank the universe against itself, and turn the tails into target weights.
 *
 * `closesBySymbol` must contain only closes at or before the decision time. The
 * caller owns that slicing, which keeps this function free of any notion of
 * "now" and therefore impossible to leak future data through.
 */
export function evaluateCrossSectional(params: {
  time: number;
  closesBySymbol: Map<string, number[]>;
  config?: Partial<CrossSectionalConfig>;
}): RebalanceTargets {
  const config = resolveCrossSectionalConfig(params.config);
  return buildTargets(params.time, rankUniverse(params.closesBySymbol, config), config);
}
