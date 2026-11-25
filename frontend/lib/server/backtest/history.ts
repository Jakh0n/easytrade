import {
  MAX_FUNDING_PER_REQUEST,
  MAX_KLINES_PER_REQUEST,
  getFundingRateRange,
  getKlinesRange,
} from "../services/binance.service";
import type { Candle, FundingRate, MarketType } from "../types/index";

/**
 * Multi-year history loader.
 *
 * Binance caps a klines request at 1000 (spot) / 1500 (futures) bars, so the old
 * engine's single request limited every backtest to one market regime. These
 * loaders page forward through time until the requested range is covered.
 */

const INTERVAL_MS: Record<string, number> = {
  "1m": 60_000,
  "3m": 180_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "2h": 7_200_000,
  "4h": 14_400_000,
  "6h": 21_600_000,
  "8h": 28_800_000,
  "12h": 43_200_000,
  "1d": 86_400_000,
  "3d": 259_200_000,
  "1w": 604_800_000,
};

const FUNDING_INTERVAL_MS = 8 * 60 * 60 * 1000;

/** Keeps request bursts under Binance's per-minute weight budget. */
const REQUEST_SPACING_MS = 150;

export function intervalToMs(interval: string): number {
  const ms = INTERVAL_MS[interval];

  if (ms === undefined) {
    throw new Error(`Qo'llab-quvvatlanmaydigan interval: ${interval}`);
  }

  return ms;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface HistoryRange {
  from: number;
  to: number;
}

export interface LoadHistoryParams extends HistoryRange {
  symbol: string;
  interval: string;
  marketType: MarketType;
  onProgress?: (loaded: number, upToTime: number) => void;
}

/**
 * Candles for the whole range, ascending by openTime and de-duplicated.
 * Pages stop advancing when the exchange returns nothing new, which also covers
 * symbols listed after `from` and ranges that reach the live edge of the market.
 */
export async function loadCandleHistory({
  symbol,
  interval,
  marketType,
  from,
  to,
  onProgress,
}: LoadHistoryParams): Promise<Candle[]> {
  if (to <= from) {
    throw new Error("`to` `from` dan katta bo'lishi kerak");
  }

  const stepMs = intervalToMs(interval);
  const pageSpanMs = stepMs * MAX_KLINES_PER_REQUEST[marketType];
  const byOpenTime = new Map<number, Candle>();

  let cursor = from;

  while (cursor < to) {
    const pageEnd = Math.min(cursor + pageSpanMs, to);
    const page = await getKlinesRange(
      symbol,
      interval,
      cursor,
      pageEnd,
      marketType,
    );

    if (page.length === 0) {
      // Either a gap in listed history or the end of available data. Skip the
      // window rather than retrying the same empty request forever.
      cursor = pageEnd;
      continue;
    }

    for (const candle of page) {
      byOpenTime.set(candle.openTime, candle);
    }

    const lastOpenTime = page[page.length - 1]!.openTime;
    cursor = Math.max(lastOpenTime + stepMs, cursor + stepMs);
    onProgress?.(byOpenTime.size, lastOpenTime);

    await delay(REQUEST_SPACING_MS);
  }

  return Array.from(byOpenTime.values()).sort(
    (left, right) => left.openTime - right.openTime,
  );
}

/** Realised funding settlements for the range, ascending by settlement time. */
export async function loadFundingHistory(
  symbol: string,
  { from, to }: HistoryRange,
): Promise<FundingRate[]> {
  const pageSpanMs = FUNDING_INTERVAL_MS * MAX_FUNDING_PER_REQUEST;
  const byTime = new Map<number, FundingRate>();

  let cursor = from;

  while (cursor < to) {
    const pageEnd = Math.min(cursor + pageSpanMs, to);
    const page = await getFundingRateRange(symbol, cursor, pageEnd);

    if (page.length === 0) {
      cursor = pageEnd;
      continue;
    }

    for (const item of page) {
      byTime.set(item.fundingTime, item);
    }

    cursor = Math.max(
      page[page.length - 1]!.fundingTime + FUNDING_INTERVAL_MS,
      cursor + FUNDING_INTERVAL_MS,
    );

    await delay(REQUEST_SPACING_MS);
  }

  return Array.from(byTime.values()).sort(
    (left, right) => left.fundingTime - right.fundingTime,
  );
}

export function daysAgo(days: number, now: number = Date.now()): number {
  return now - days * 86_400_000;
}
