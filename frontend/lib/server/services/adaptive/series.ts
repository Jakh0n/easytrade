import type { Candle } from "../../types/index";
import {
  calculateATRSeries,
  calculateRSISeries,
} from "../indicators.series";
import { calculateEMA } from "../indicators.service";
import { classifyRegimeSeries } from "../regime.service";
import type { AdaptiveSeries } from "./types";

/**
 * Precomputes every series the adaptive strategy reads, once per dataset.
 * Both the backtest engine and a live request use this, so the numbers a signal
 * is built from cannot drift between research and production.
 */
export function buildAdaptiveSeries(candles: Candle[]): AdaptiveSeries {
  const closes = candles.map((candle) => candle.close);

  return {
    ema20: calculateEMA(closes, 20),
    ema50: calculateEMA(closes, 50),
    ema200: calculateEMA(closes, 200),
    rsi: calculateRSISeries(closes, 14),
    atr: calculateATRSeries(candles, 14),
    regime: classifyRegimeSeries(candles),
  };
}

export interface RangeBounds {
  high: number;
  low: number;
  mid: number;
  width: number;
}

/** Highest high and lowest low over the bars ending at `index` (inclusive). */
export function rangeBounds(
  candles: Candle[],
  index: number,
  lookback: number,
): RangeBounds | null {
  const start = Math.max(0, index - lookback + 1);

  if (index < start) {
    return null;
  }

  let high = -Infinity;
  let low = Infinity;

  for (let i = start; i <= index; i++) {
    const candle = candles[i]!;
    high = Math.max(high, candle.high);
    low = Math.min(low, candle.low);
  }

  if (!Number.isFinite(high) || !Number.isFinite(low) || high <= low) {
    return null;
  }

  return { high, low, mid: (high + low) / 2, width: high - low };
}

/** Lowest low over the bars ending at `index` (inclusive). */
export function lowestLow(
  candles: Candle[],
  index: number,
  lookback: number,
): number {
  const start = Math.max(0, index - lookback + 1);
  let low = Infinity;

  for (let i = start; i <= index; i++) {
    low = Math.min(low, candles[i]!.low);
  }

  return low;
}

/** Highest high over the bars ending at `index` (inclusive). */
export function highestHigh(
  candles: Candle[],
  index: number,
  lookback: number,
): number {
  const start = Math.max(0, index - lookback + 1);
  let high = -Infinity;

  for (let i = start; i <= index; i++) {
    high = Math.max(high, candles[i]!.high);
  }

  return high;
}
