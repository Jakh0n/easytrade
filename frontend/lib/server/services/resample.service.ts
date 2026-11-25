import type { Candle } from "../types/index";

/**
 * Higher-timeframe context derived from the entry timeframe.
 *
 * A strategy that reads 4H trend while entering on 1H must never see a 4H candle
 * that has not finished yet — that is the most common and most flattering form of
 * look-ahead bias in a multi-timeframe backtest. Aggregating from the entry
 * series and exposing only *closed* higher-timeframe bars removes the problem,
 * and because exchange candles are aligned to UTC boundaries the aggregate is
 * identical to the natively fetched higher timeframe.
 */

export interface HigherTimeframe {
  candles: Candle[];
  /**
   * For every base-bar index, the index of the newest higher-timeframe candle
   * that had already closed by that bar. `-1` while no bar has closed yet.
   */
  closedIndexForBase: number[];
}

export function aggregateCandles(
  base: Candle[],
  bucketMs: number,
): HigherTimeframe {
  if (!Number.isFinite(bucketMs) || bucketMs <= 0) {
    throw new Error("bucketMs musbat son bo'lishi kerak");
  }

  const candles: Candle[] = [];
  const closedIndexForBase = new Array<number>(base.length).fill(-1);
  const bucketOfBase = new Array<number>(base.length).fill(-1);

  let currentBucket: number | null = null;

  for (let i = 0; i < base.length; i++) {
    const candle = base[i]!;
    const bucket = Math.floor(candle.openTime / bucketMs);

    if (bucket !== currentBucket) {
      currentBucket = bucket;
      candles.push({ ...candle });
    } else {
      const open = candles[candles.length - 1]!;
      open.high = Math.max(open.high, candle.high);
      open.low = Math.min(open.low, candle.low);
      open.close = candle.close;
      open.closeTime = candle.closeTime;
      open.volume += candle.volume;
    }

    bucketOfBase[i] = candles.length - 1;
  }

  for (let i = 0; i < base.length; i++) {
    const aggregateIndex = bucketOfBase[i]!;
    const isLastBarOfBucket =
      i === base.length - 1 || bucketOfBase[i + 1]! !== aggregateIndex;

    // The aggregate bar only counts as closed on the base bar that completes it.
    closedIndexForBase[i] = isLastBarOfBucket
      ? aggregateIndex
      : aggregateIndex - 1;
  }

  return { candles, closedIndexForBase };
}
