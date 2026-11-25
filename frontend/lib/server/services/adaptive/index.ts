import type { StrategyChecklistItem } from "../../types/index";
import { regimeSnapshotAt } from "../regime.service";
import type { HigherTimeframe } from "../resample.service";
import { rangeFade, squeezeBreakout, trendPullback } from "./playbooks";
import { buildAdaptiveSeries } from "./series";
import type {
  AdaptiveConfig,
  AdaptiveInput,
  AdaptivePlaybook,
  AdaptiveSeries,
  AdaptiveSide,
  AdaptiveSignal,
  AdaptiveTarget,
  HtfSnapshot,
  PlaybookContext,
  PlaybookResult,
} from "./types";

/**
 * Regime-adaptive futures strategy.
 *
 * The higher timeframe decides *whether and how* to trade; the entry timeframe
 * decides *where*. Nothing fires in a high-volatility chop regime, because the
 * measured cost of trading noise is the single largest drag on a futures account.
 *
 * `evaluateAdaptive` is pure: identical inputs give identical output, and the
 * same function serves the backtest and any live caller.
 */

export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveConfig = {
  enabledPlaybooks: ["trend_pullback", "range_fade", "squeeze_breakout"],
  minRiskReward: 1.6,
  stopAtrBuffer: 0.4,
  minStopAtrMultiple: 0.8,
  maxStopPercent: 6,
  minAtrPercent: 0.25,
  swingLookback: 10,
  rangeLookback: 40,
  pullbackBars: 4,
  impulseAtrMultiple: 1,
  maxExtensionAtr: 2.5,
  trendRsiMin: 38,
  trendRsiMax: 68,
  rangeRsiLong: 45,
  rangeRsiShort: 55,
  rangeEdgeFraction: 0.2,
  squeezeExpansionAtr: 1.3,
  fundingVetoRate: 0.0005,
  firstTargetFraction: 0.5,
};

const PLAYBOOKS: Record<
  AdaptivePlaybook,
  (ctx: PlaybookContext) => PlaybookResult | null
> = {
  trend_pullback: trendPullback,
  range_fade: rangeFade,
  squeeze_breakout: squeezeBreakout,
};

export function blendedRiskReward(
  entryPrice: number,
  stopLoss: number,
  targets: AdaptiveTarget[],
): number {
  const risk = Math.abs(entryPrice - stopLoss);

  if (risk <= 0) {
    return 0;
  }

  return targets.reduce(
    (total, target) =>
      total + target.fraction * (Math.abs(target.price - entryPrice) / risk),
    0,
  );
}

function targetsOrdered(
  targets: AdaptiveTarget[],
  side: AdaptiveSide,
  entryPrice: number,
): boolean {
  return targets.every((target) =>
    side === "long" ? target.price > entryPrice : target.price < entryPrice,
  );
}

/**
 * Crowded-side veto. Paying 0.05% every 8 hours to hold the popular direction
 * quietly erases a 2R edge on intraday holds, so those entries are skipped.
 */
function fundingBlocks(
  side: AdaptiveSide,
  fundingRate: number | null,
  config: AdaptiveConfig,
): boolean {
  if (fundingRate === null || !Number.isFinite(fundingRate)) {
    return false;
  }

  return side === "long"
    ? fundingRate > config.fundingVetoRate
    : fundingRate < -config.fundingVetoRate;
}

function scoreSignal(
  checklist: StrategyChecklistItem[],
  riskReward: number,
  adx: number,
): number {
  const passed = checklist.filter((entry) => entry.passed).length;
  const base = (passed / checklist.length) * 65;
  const rrBonus = Math.min(20, Math.max(0, (riskReward - 1.5) * 10));
  const adxBonus = Number.isFinite(adx) ? Math.min(15, Math.max(0, adx - 15)) : 0;

  return Math.round(Math.min(99, base + rrBonus + adxBonus));
}

function resolveContext(input: AdaptiveInput): PlaybookContext | null {
  const { candles, index, series, htf, config, marketType } = input;
  const candle = candles[index];

  if (!candle || !htf) {
    return null;
  }

  const atr = series.atr[index] ?? NaN;
  const ema20 = series.ema20[index] ?? NaN;
  const ema50 = series.ema50[index] ?? NaN;
  const rsi = series.rsi[index] ?? NaN;

  if (
    !Number.isFinite(atr) ||
    atr <= 0 ||
    !Number.isFinite(ema20) ||
    !Number.isFinite(ema50) ||
    !Number.isFinite(rsi)
  ) {
    return null;
  }

  return {
    candles,
    index,
    candle,
    price: candle.close,
    atr,
    ema20,
    ema50,
    rsi,
    htf,
    config,
    marketType,
  };
}

function finalize(
  ctx: PlaybookContext,
  result: PlaybookResult,
): AdaptiveSignal | null {
  const { price, atr, config, htf } = ctx;
  const { side, stopLoss, targets } = result;

  const stopDistance = Math.abs(price - stopLoss);
  const stopPercent = (stopDistance / price) * 100;

  if (
    stopDistance < config.minStopAtrMultiple * atr * 0.99 ||
    stopPercent > config.maxStopPercent ||
    !targetsOrdered(targets, side, price)
  ) {
    return null;
  }

  const riskReward = blendedRiskReward(price, stopLoss, targets);

  if (riskReward < config.minRiskReward) {
    return null;
  }

  return {
    side,
    playbook: result.playbook,
    playbookLabel: result.playbookLabel,
    regime: htf.regime,
    entryPrice: price,
    stopLoss,
    targets,
    riskReward,
    score: scoreSignal(result.checklist, riskReward, htf.adx),
    reason: result.reason,
    checklist: result.checklist,
  };
}

export function evaluateAdaptive(input: AdaptiveInput): AdaptiveSignal | null {
  const ctx = resolveContext(input);

  if (!ctx) {
    return null;
  }

  // Chop and undefined regimes are simply not traded. Sitting out is the only
  // reliable way to survive them.
  if (ctx.htf.regime === "volatile_chop" || ctx.htf.regime === "unknown") {
    return null;
  }

  if ((ctx.atr / ctx.price) * 100 < ctx.config.minAtrPercent) {
    return null;
  }

  for (const name of ctx.config.enabledPlaybooks) {
    const result = PLAYBOOKS[name](ctx);

    if (!result) {
      continue;
    }

    if (fundingBlocks(result.side, input.fundingRate, ctx.config)) {
      return null;
    }

    return finalize(ctx, result);
  }

  return null;
}

/**
 * Higher-timeframe snapshot for a base-timeframe bar, using only the newest
 * closed higher-timeframe candle.
 */
export function htfSnapshotFor(
  baseIndex: number,
  higherTimeframe: HigherTimeframe,
  higherSeries: AdaptiveSeries,
): HtfSnapshot | null {
  const htfIndex = higherTimeframe.closedIndexForBase[baseIndex] ?? -1;

  if (htfIndex < 0) {
    return null;
  }

  const snapshot = regimeSnapshotAt(higherSeries.regime, htfIndex);
  const candle = higherTimeframe.candles[htfIndex];

  if (!snapshot || !candle) {
    return null;
  }

  const ema200 = higherSeries.ema200[htfIndex] ?? NaN;

  return {
    regime: snapshot.regime,
    adx: snapshot.adx,
    price: candle.close,
    ema200,
    directionUp: snapshot.directionUp,
  };
}

export { buildAdaptiveSeries };
export * from "./types";
