import { RESEARCH_UNIVERSE } from "../../backtest/portfolio";
import type {
  Candle,
  CrossSectionalBookResponse,
  CrossSectionalPositionResult,
  CrossSectionalRankResult,
  MarketType,
} from "../../types/index";
import { getKlines } from "../binance.service";
import {
  evaluateCrossSectional,
  requiredHistoryBars,
  resolveCrossSectionalConfig,
} from "./index";
import type { CrossSectionalConfig, MomentumScore } from "./types";

/**
 * Live cross-sectional book.
 *
 * Calls the same `evaluateCrossSectional` the backtest uses, so the signal a user
 * sees is produced by the exact code that was measured. The only work this service
 * does is fetching prices, dropping the unfinished bar and turning target weights
 * into round numbers a person can act on.
 */

/** Extra bars beyond the warmup, so the ranking is not run on a bare minimum. */
const HISTORY_PADDING_BARS = 40;

const CONCURRENCY = 5;
const REQUEST_DELAY_MS = 120;
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CachedBook {
  key: string;
  data: CrossSectionalBookResponse;
  expiresAt: number;
}

let cache: CachedBook | null = null;

export interface BuildBookParams {
  interval?: string;
  marketType?: MarketType;
  capital?: number;
  symbols?: string[];
  config?: Partial<CrossSectionalConfig>;
}

/**
 * Candles with the in-progress bar removed.
 *
 * Binance returns the current, unfinished candle as the last element. Ranking on
 * it would mean the book changes with every tick and, worse, would not match the
 * backtest, which only ever sees closed bars.
 */
function closedCandles(candles: Candle[], now: number): Candle[] {
  return candles.filter((candle) => candle.closeTime <= now);
}

async function fetchInPool<T>(
  symbols: string[],
  worker: (symbol: string) => Promise<T | null>,
): Promise<Array<{ symbol: string; value: T }>> {
  const results: Array<{ symbol: string; value: T }> = [];
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (cursor < symbols.length) {
      const symbol = symbols[cursor]!;
      cursor += 1;

      const value = await worker(symbol);

      if (value !== null) {
        results.push({ symbol, value });
      }

      await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, symbols.length) }, runWorker),
  );

  return results;
}

function toRanking(
  ranked: MomentumScore[],
  bookSymbols: Set<string>,
): CrossSectionalRankResult[] {
  return ranked.map((item, index) => ({
    symbol: item.symbol,
    rank: index + 1,
    score: item.score,
    lookbackReturn: item.rawReturn,
    volatility: item.volatility,
    inBook: bookSymbols.has(item.symbol),
  }));
}

export async function buildCrossSectionalBook(
  params: BuildBookParams = {},
): Promise<CrossSectionalBookResponse> {
  const interval = params.interval ?? "1d";
  const marketType = params.marketType ?? "futures";
  const capital = params.capital ?? 10_000;
  const symbols = params.symbols ?? RESEARCH_UNIVERSE;
  const config = resolveCrossSectionalConfig(params.config);
  const cacheKey = `${marketType}:${interval}:${symbols.join(",")}:${JSON.stringify(config)}`;

  const cached = cache;

  if (cached && cached.key === cacheKey && cached.expiresAt > Date.now()) {
    return { ...cached.data, capital, positions: rescale(cached.data, capital) };
  }

  const now = Date.now();
  const limit = requiredHistoryBars(config) + HISTORY_PADDING_BARS;

  const fetched = await fetchInPool(symbols, async (symbol) => {
    try {
      const candles = closedCandles(
        await getKlines(symbol, interval, limit, marketType),
        now,
      );

      return candles.length >= requiredHistoryBars(config) ? candles : null;
    } catch {
      return null;
    }
  });

  if (fetched.length === 0) {
    throw new Error("Universum uchun narx ma'lumoti olinmadi");
  }

  const closesBySymbol = new Map(
    fetched.map((item) => [
      item.symbol,
      item.value.map((candle) => candle.close),
    ]),
  );
  const lastPrices = new Map(
    fetched.map((item) => [
      item.symbol,
      item.value[item.value.length - 1]!.close,
    ]),
  );

  const asOf = Math.max(
    ...fetched.map((item) => item.value[item.value.length - 1]!.closeTime),
  );

  const targets = evaluateCrossSectional({ time: asOf, closesBySymbol, config });
  const bookSymbols = new Set(
    targets.positions.map((position) => position.symbol),
  );

  const positions: CrossSectionalPositionResult[] = targets.positions.map(
    (position) => {
      const price = lastPrices.get(position.symbol)!;
      const notional = Math.abs(position.weight) * capital;

      return {
        symbol: position.symbol,
        side: position.side,
        score: position.score,
        lookbackReturn:
          targets.ranked.find((item) => item.symbol === position.symbol)
            ?.rawReturn ?? 0,
        allocationPercent: Math.abs(position.weight) * 100,
        price,
        notional,
        quantity: notional / price,
      };
    },
  );

  const response: CrossSectionalBookResponse = {
    interval,
    marketType,
    capital,
    asOf: new Date(asOf).toISOString(),
    rebalanceEveryBars: config.rebalanceEveryBars,
    universeSize: symbols.length,
    ranked: targets.ranked.length,
    skipReason: targets.skipReason,
    grossExposure: positions.reduce(
      (total, position) => total + position.allocationPercent,
      0,
    ),
    netExposure: targets.positions.reduce(
      (total, position) => total + position.weight * 100,
      0,
    ),
    positions,
    ranking: toRanking(targets.ranked, bookSymbols),
    skippedSymbols: symbols.filter((symbol) => !closesBySymbol.has(symbol)),
    updatedAt: new Date().toISOString(),
  };

  cache = { key: cacheKey, data: response, expiresAt: Date.now() + CACHE_TTL_MS };

  return response;
}

/**
 * Position sizes for a different capital amount. Weights do not depend on capital,
 * so changing it must not trigger a fresh round of price requests.
 */
function rescale(
  book: CrossSectionalBookResponse,
  capital: number,
): CrossSectionalPositionResult[] {
  return book.positions.map((position) => {
    const notional = (position.allocationPercent / 100) * capital;

    return { ...position, notional, quantity: notional / position.price };
  });
}
