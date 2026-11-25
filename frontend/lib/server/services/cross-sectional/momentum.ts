import type { CrossSectionalConfig, MomentumScore } from "./types";

/**
 * Momentum scoring. Pure functions over closing prices so the same code ranks
 * the universe in a backtest and in a live signal run.
 */

/** Bars of history a symbol needs before it can be scored at all. */
export function requiredHistoryBars(config: CrossSectionalConfig): number {
  return (
    Math.max(
      config.lookbackBars + config.skipRecentBars,
      config.volatilityBars,
    ) + 1
  );
}

/** Standard deviation of bar-over-bar returns across the last `bars` closes. */
export function returnVolatility(closes: number[], bars: number): number {
  if (bars < 2 || closes.length < bars + 1) {
    return NaN;
  }

  const returns: number[] = [];

  for (let index = closes.length - bars; index < closes.length; index++) {
    const previous = closes[index - 1]!;
    const current = closes[index]!;

    if (previous <= 0 || current <= 0) {
      return NaN;
    }

    returns.push(current / previous - 1);
  }

  const mean =
    returns.reduce((total, value) => total + value, 0) / returns.length;
  const variance =
    returns.reduce((total, value) => total + (value - mean) ** 2, 0) /
    (returns.length - 1);

  return Math.sqrt(variance);
}

/**
 * Momentum of one symbol as of the last close in `closes`.
 *
 * Dividing the return by its volatility is what stops the ranking from simply
 * selecting the most volatile symbol in the universe: without it, a coin that
 * moves twice as much scores twice as high for the same quality of trend, and the
 * portfolio silently concentrates its risk in whatever is currently wildest.
 */
export function scoreSymbol(
  symbol: string,
  closes: number[],
  config: CrossSectionalConfig,
): MomentumScore | null {
  if (closes.length < requiredHistoryBars(config)) {
    return null;
  }

  const endIndex = closes.length - 1 - config.skipRecentBars;
  const startIndex = endIndex - config.lookbackBars;

  if (startIndex < 0) {
    return null;
  }

  const start = closes[startIndex]!;
  const end = closes[endIndex]!;

  if (!(start > 0) || !(end > 0)) {
    return null;
  }

  const rawReturn = end / start - 1;
  const volatility = returnVolatility(closes, config.volatilityBars);

  if (!Number.isFinite(volatility) || volatility <= 0) {
    return null;
  }

  return {
    symbol,
    rawReturn,
    volatility,
    score: config.riskAdjusted ? rawReturn / volatility : rawReturn,
  };
}

/**
 * Universe ranked from strongest to weakest.
 *
 * Scores are centred on the universe median before ranking. Ranking alone would
 * give the same order, but the centred value is what `minAbsScore` has to be
 * measured against: in a market where everything rose 40%, an absolute score of
 * +0.3 is not strength, it is average.
 */
export function rankUniverse(
  closesBySymbol: Map<string, number[]>,
  config: CrossSectionalConfig,
): MomentumScore[] {
  const scored: MomentumScore[] = [];

  for (const [symbol, closes] of closesBySymbol) {
    const score = scoreSymbol(symbol, closes, config);

    if (score) {
      scored.push(score);
    }
  }

  if (scored.length === 0) {
    return [];
  }

  const median = medianOf(scored.map((item) => item.score));

  return scored
    .map((item) => ({ ...item, score: item.score - median }))
    .sort((left, right) => right.score - left.score);
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}
