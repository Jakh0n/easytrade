import {
  calculateADXSeries,
  calculateATRSeries,
  emaSlopeInAtr,
  percentileRank,
} from "./indicators.series";
import { calculateEMA } from "./indicators.service";
import type { Candle, MarketRegime } from "../types/index";

/**
 * Market regime classification.
 *
 * The same setup behaves completely differently depending on whether price is
 * trending, ranging or thrashing around. Tagging every bar lets the report show
 * performance *per regime* instead of one blended number that hides the fact a
 * strategy only ever worked in one kind of market.
 */

export const REGIME_LABELS: Record<MarketRegime, string> = {
  trend_up: "Ko'tarilish trendi",
  trend_down: "Tushish trendi",
  range: "Yon harakat (range)",
  squeeze: "Siqilish (past volatillik)",
  volatile_chop: "Yuqori volatil chop",
  unknown: "Aniqlanmagan",
};

export interface RegimeOptions {
  adxPeriod: number;
  atrPeriod: number;
  emaPeriod: number;
  slopeLookback: number;
  /** Window used to rank current ATR against the asset's own history. */
  volatilityWindow: number;
  trendAdx: number;
  rangeAdx: number;
  highVolatilityPercentile: number;
  lowVolatilityPercentile: number;
}

export const DEFAULT_REGIME_OPTIONS: RegimeOptions = {
  adxPeriod: 14,
  atrPeriod: 14,
  emaPeriod: 200,
  slopeLookback: 20,
  volatilityWindow: 200,
  trendAdx: 25,
  rangeAdx: 20,
  highVolatilityPercentile: 85,
  lowVolatilityPercentile: 15,
};

export interface RegimeSeries {
  regimes: MarketRegime[];
  adx: number[];
  plusDi: number[];
  minusDi: number[];
  atr: number[];
  atrPercentile: number[];
  ema: number[];
}

export interface RegimeSnapshot {
  regime: MarketRegime;
  adx: number;
  atr: number;
  atrPercentile: number;
  ema: number;
  directionUp: boolean;
}

function classifyBar(
  adx: number,
  plusDi: number,
  minusDi: number,
  atrPercentile: number,
  slope: number,
  options: RegimeOptions,
): MarketRegime {
  if (!Number.isFinite(adx) || !Number.isFinite(atrPercentile)) {
    return "unknown";
  }

  const directional = adx >= options.trendAdx;

  // Volatility extremes are checked first: a market can print a high ADX while
  // whipsawing, and trading that is how accounts die.
  if (atrPercentile >= options.highVolatilityPercentile && !directional) {
    return "volatile_chop";
  }

  if (atrPercentile <= options.lowVolatilityPercentile && adx < options.trendAdx) {
    return "squeeze";
  }

  const slopeConfirms = Number.isFinite(slope) && Math.abs(slope) >= 1;
  const trending = directional || (adx >= options.rangeAdx && slopeConfirms);

  if (!trending) {
    return "range";
  }

  if (plusDi > minusDi && (!Number.isFinite(slope) || slope > 0)) {
    return "trend_up";
  }

  if (minusDi > plusDi && (!Number.isFinite(slope) || slope < 0)) {
    return "trend_down";
  }

  // Strong ADX but direction and slope disagree — treat as untradeable range.
  return "range";
}

export function classifyRegimeSeries(
  candles: Candle[],
  overrides: Partial<RegimeOptions> = {},
): RegimeSeries {
  const options = { ...DEFAULT_REGIME_OPTIONS, ...overrides };
  const closes = candles.map((candle) => candle.close);
  const atr = calculateATRSeries(candles, options.atrPeriod);
  const { adx, plusDi, minusDi } = calculateADXSeries(candles, options.adxPeriod);
  const ema = calculateEMA(closes, options.emaPeriod);

  const atrPercentile = new Array<number>(candles.length).fill(NaN);
  const regimes = new Array<MarketRegime>(candles.length).fill("unknown");

  for (let i = 0; i < candles.length; i++) {
    const currentAtr = atr[i]!;

    if (Number.isFinite(currentAtr)) {
      const windowStart = Math.max(0, i - options.volatilityWindow + 1);
      atrPercentile[i] = percentileRank(
        atr.slice(windowStart, i + 1),
        currentAtr,
      );
    }

    regimes[i] = classifyBar(
      adx[i]!,
      plusDi[i]!,
      minusDi[i]!,
      atrPercentile[i]!,
      emaSlopeInAtr(ema, i, currentAtr, options.slopeLookback),
      options,
    );
  }

  return { regimes, adx, plusDi, minusDi, atr, atrPercentile, ema };
}

/** Regime state at a single bar, for callers that only need the latest reading. */
export function regimeSnapshotAt(
  series: RegimeSeries,
  index: number,
): RegimeSnapshot | null {
  const regime = series.regimes[index];

  if (regime === undefined) {
    return null;
  }

  return {
    regime,
    adx: series.adx[index] ?? NaN,
    atr: series.atr[index] ?? NaN,
    atrPercentile: series.atrPercentile[index] ?? NaN,
    ema: series.ema[index] ?? NaN,
    directionUp: (series.plusDi[index] ?? 0) >= (series.minusDi[index] ?? 0),
  };
}
