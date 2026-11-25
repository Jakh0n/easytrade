import type { BacktestSide } from "../../backtest/types";

/**
 * Cross-sectional momentum: rank the universe against itself instead of
 * predicting one symbol in isolation.
 *
 * Every strategy measured so far tried to answer "will this pair go up?" — a
 * question the market has already arbitraged away on liquid perpetuals. This one
 * answers "which pairs are outperforming their peers?", holds the leaders long
 * and the laggards short, and therefore does not need a directional call at all.
 * When the whole market drops, the short leg pays for the long leg and what
 * remains is the spread between winners and losers.
 */

export type WeightingScheme = "equal" | "inverse_vol";

/**
 * `market_neutral` is the point of the strategy: matched long and short legs
 * cancel the market factor. The directional modes exist so a backtest can show
 * how much of any result came from the spread and how much from being long beta.
 */
export type ExposureMode = "market_neutral" | "long_only" | "short_only";

export interface CrossSectionalConfig {
  /** Bars used to measure momentum. */
  lookbackBars: number;
  /**
   * Bars closest to the rebalance excluded from the score. Very recent returns
   * mean-revert, so the classical momentum construction skips them.
   */
  skipRecentBars: number;
  /** Bars used to estimate volatility for risk adjustment and sizing. */
  volatilityBars: number;
  /** How many symbols to hold per leg. */
  positionsPerLeg: number;
  /** Rebalance cadence, in bars of the base interval. */
  rebalanceEveryBars: number;
  /** Total notional across both legs, as a multiple of equity. */
  grossLeverage: number;
  weighting: WeightingScheme;
  exposure: ExposureMode;
  /**
   * Minimum absolute score required to take a position. Filters out rebalances
   * where the whole universe is flat and the ranking is noise.
   */
  minAbsScore: number;
  /** Divide the lookback return by its volatility rather than ranking raw return. */
  riskAdjusted: boolean;
}

export interface MomentumScore {
  symbol: string;
  /** Simple return over the scored window. */
  rawReturn: number;
  /** Annualisation-free volatility of bar returns over `volatilityBars`. */
  volatility: number;
  /** Value the ranking is done on. */
  score: number;
}

export interface TargetPosition {
  symbol: string;
  side: BacktestSide;
  /** Signed share of equity: positive long, negative short. */
  weight: number;
  score: number;
}

export interface RebalanceTargets {
  time: number;
  positions: TargetPosition[];
  /** Every symbol that had enough history to be ranked at this rebalance. */
  ranked: MomentumScore[];
  /** Why the rebalance produced no positions, when it produced none. */
  skipReason: "universe_too_small" | "scores_too_weak" | null;
}
