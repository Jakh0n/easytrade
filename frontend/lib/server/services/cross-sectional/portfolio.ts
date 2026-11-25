import type {
  CrossSectionalConfig,
  MomentumScore,
  RebalanceTargets,
  TargetPosition,
} from "./types";

/**
 * Turns a ranking into target weights.
 *
 * Two rules protect the neutrality the strategy depends on. The legs are always
 * truncated to the same length, so a market where only the long side clears the
 * score threshold produces a smaller balanced book rather than a directional bet.
 * And each leg's weights are normalised independently, so inverse-volatility
 * sizing cannot leave the long side carrying more notional than the short side.
 */

function inverseVolWeights(leg: MomentumScore[]): number[] {
  const inverses = leg.map((item) =>
    item.volatility > 0 ? 1 / item.volatility : 0,
  );
  const total = inverses.reduce((sum, value) => sum + value, 0);

  if (total <= 0) {
    return leg.map(() => 1 / leg.length);
  }

  return inverses.map((value) => value / total);
}

function legWeights(
  leg: MomentumScore[],
  config: CrossSectionalConfig,
): number[] {
  if (leg.length === 0) {
    return [];
  }

  return config.weighting === "inverse_vol"
    ? inverseVolWeights(leg)
    : leg.map(() => 1 / leg.length);
}

function toPositions(
  leg: MomentumScore[],
  legNotional: number,
  direction: 1 | -1,
  config: CrossSectionalConfig,
): TargetPosition[] {
  const shares = legWeights(leg, config);

  return leg.map((item, index) => ({
    symbol: item.symbol,
    side: direction === 1 ? ("long" as const) : ("short" as const),
    weight: direction * shares[index]! * legNotional,
    score: item.score,
  }));
}

function legSizes(
  longCount: number,
  shortCount: number,
  config: CrossSectionalConfig,
): { longs: number; shorts: number } {
  if (config.exposure === "long_only") {
    return { longs: longCount, shorts: 0 };
  }

  if (config.exposure === "short_only") {
    return { longs: 0, shorts: shortCount };
  }

  const balanced = Math.min(longCount, shortCount);
  return { longs: balanced, shorts: balanced };
}

export function buildTargets(
  time: number,
  ranked: MomentumScore[],
  config: CrossSectionalConfig,
): RebalanceTargets {
  const minUniverse =
    config.exposure === "market_neutral"
      ? config.positionsPerLeg * 2
      : config.positionsPerLeg;

  if (ranked.length < minUniverse) {
    return {
      time,
      positions: [],
      ranked,
      skipReason: "universe_too_small",
    };
  }

  const strongest = ranked
    .filter((item) => item.score >= config.minAbsScore)
    .slice(0, config.positionsPerLeg);

  const weakest = ranked
    .filter((item) => item.score <= -config.minAbsScore)
    .slice(-config.positionsPerLeg)
    .reverse();

  const sizes = legSizes(strongest.length, weakest.length, config);
  const longs = strongest.slice(0, sizes.longs);
  const shorts = weakest.slice(0, sizes.shorts);

  if (longs.length === 0 && shorts.length === 0) {
    return { time, positions: [], ranked, skipReason: "scores_too_weak" };
  }

  const activeLegs = (longs.length > 0 ? 1 : 0) + (shorts.length > 0 ? 1 : 0);
  const legNotional = config.grossLeverage / activeLegs;

  return {
    time,
    positions: [
      ...toPositions(longs, legNotional, 1, config),
      ...toPositions(shorts, legNotional, -1, config),
    ],
    ranked,
    skipReason: null,
  };
}
