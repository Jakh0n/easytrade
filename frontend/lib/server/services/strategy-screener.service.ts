import { buildEmaSmcAnalysis } from "./ema-smc.strategy.service";
import { buildLuxSmcAnalysis } from "./lux-smc.strategy.service";
import { buildFqAnalysis } from "./fq.strategy.service";
import { getAll24hrTickers } from "./binance.service";
import type {
  CustomStrategyId,
  EmaSmcScreenerCoinResult,
  EmaSmcScreenerResponse,
  MarketType,
} from "../types/index";

const EXCLUDED_SYMBOLS = new Set([
  "USDCUSDT",
  "BUSDUSDT",
  "TUSDUSDT",
  "FDUSDUSDT",
  "DAIUSDT",
  "EURUSDT",
  "USDPUSDT",
]);

const RESULT_LIMIT = 15;
const MIN_QUOTE_VOLUME = 100_000;
const MAX_SCAN = 100;
const CONCURRENCY = 4;
const CACHE_TTL_MS = 5 * 60 * 1000;
const REQUEST_DELAY_MS = 150;

let cache: {
  key: string;
  data: EmaSmcScreenerResponse;
  expiresAt: number;
} | null = null;

function isScannableSymbol(symbol: string): boolean {
  if (!symbol.endsWith("USDT")) return false;
  if (EXCLUDED_SYMBOLS.has(symbol)) return false;
  if (
    symbol.includes("UP") ||
    symbol.includes("DOWN") ||
    symbol.includes("BEAR") ||
    symbol.includes("BULL")
  ) {
    return false;
  }
  return true;
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R | null>,
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  async function runWorker(): Promise<void> {
    while (index < items.length) {
      const current = items[index]!;
      index += 1;
      const result = await worker(current);
      if (result) results.push(result);
      if (REQUEST_DELAY_MS > 0) {
        await new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, runWorker),
  );

  return results;
}

export function computeEmaSmcOpportunityScore(params: {
  score: number;
  verdict: EmaSmcScreenerCoinResult["verdict"];
  riskReward: number;
  hasSweep: boolean;
  hasStructure: boolean;
  quoteVolume: number;
  hasSignal?: boolean;
}): number {
  let total = params.score;

  if (params.verdict === "enter") total += 15;
  else if (params.verdict === "wait") total += 5;

  if (params.hasSweep) total += 10;
  if (params.hasStructure) total += 8;
  if (params.hasSignal) total += 10;
  total += Math.min(12, params.riskReward * 3);

  if (params.quoteVolume > 5_000_000) total += 5;
  else if (params.quoteVolume > 1_000_000) total += 3;

  return Math.round(total);
}

async function scanSymbol(
  symbol: string,
  priceChangePercent: number,
  quoteVolume: number,
  marketType: MarketType,
): Promise<EmaSmcScreenerCoinResult | null> {
  try {
    const analysis = await buildEmaSmcAnalysis(symbol, marketType);

    if (analysis.verdict === "avoid") return null;

    return {
      symbol: analysis.symbol,
      currentPrice: analysis.currentPrice,
      priceChangePercent,
      quoteVolume,
      side: analysis.side,
      verdict: analysis.verdict,
      verdictLabel: analysis.verdictLabel,
      score: analysis.score,
      reason: analysis.reason,
      trendDirection: analysis.trendDirection,
      riskReward: analysis.riskReward,
      entryType: analysis.entryType,
      stopLoss: analysis.stopLoss,
      takeProfit: analysis.takeProfit,
      sweep: analysis.sweep,
      structure: analysis.structure,
      opportunityScore: computeEmaSmcOpportunityScore({
        score: analysis.score,
        verdict: analysis.verdict,
        riskReward: analysis.riskReward,
        hasSweep: analysis.sweep !== null,
        hasStructure: analysis.structure !== null,
        quoteVolume,
      }),
    };
  } catch {
    return null;
  }
}

async function scanLuxSmcSymbol(
  symbol: string,
  priceChangePercent: number,
  quoteVolume: number,
  marketType: MarketType,
): Promise<EmaSmcScreenerCoinResult | null> {
  try {
    const analysis = await buildLuxSmcAnalysis(symbol, marketType);

    if (analysis.verdict === "avoid") return null;

    const structure = analysis.swingStructure
      ? { type: analysis.swingStructure.type, level: analysis.swingStructure.level }
      : analysis.internalStructure
        ? {
            type: analysis.internalStructure.type,
            level: analysis.internalStructure.level,
          }
        : null;

    return {
      symbol: analysis.symbol,
      currentPrice: analysis.currentPrice,
      priceChangePercent,
      quoteVolume,
      side: analysis.side,
      verdict: analysis.verdict,
      verdictLabel: analysis.verdictLabel,
      score: analysis.score,
      reason: analysis.reason,
      trendDirection: analysis.swingTrend ?? "bullish",
      riskReward: analysis.riskReward,
      entryType: analysis.entryType,
      stopLoss: analysis.stopLoss,
      takeProfit: analysis.takeProfit,
      sweep: null,
      structure,
      opportunityScore: computeEmaSmcOpportunityScore({
        score: analysis.score,
        verdict: analysis.verdict,
        riskReward: analysis.riskReward,
        hasSweep: false,
        hasStructure: structure !== null,
        hasSignal: analysis.signal !== null,
        quoteVolume,
      }),
      obSignal: analysis.signal?.type ?? null,
    };
  } catch {
    return null;
  }
}

async function scanFqSymbol(
  symbol: string,
  priceChangePercent: number,
  quoteVolume: number,
  marketType: MarketType,
): Promise<EmaSmcScreenerCoinResult | null> {
  try {
    const analysis = await buildFqAnalysis(symbol, marketType);

    if (analysis.verdict === "avoid") return null;

    return {
      symbol: analysis.symbol,
      currentPrice: analysis.currentPrice,
      priceChangePercent,
      quoteVolume,
      side: analysis.side,
      verdict: analysis.verdict,
      verdictLabel: analysis.verdictLabel,
      score: analysis.score,
      reason: analysis.reason,
      trendDirection: analysis.side === "short" ? "bearish" : "bullish",
      riskReward: analysis.riskReward,
      entryType: null,
      stopLoss: analysis.stopLoss,
      takeProfit: analysis.takeProfit,
      sweep: null,
      structure: null,
      setup: analysis.setup,
      opportunityScore: computeEmaSmcOpportunityScore({
        score: analysis.score,
        verdict: analysis.verdict,
        riskReward: analysis.riskReward,
        hasSweep: false,
        hasStructure: false,
        hasSignal: analysis.signalBarsAgo !== null,
        quoteVolume,
      }),
    };
  } catch {
    return null;
  }
}

async function scanUniverse(
  marketType: MarketType,
  worker: (
    symbol: string,
    priceChangePercent: number,
    quoteVolume: number,
  ) => Promise<EmaSmcScreenerCoinResult | null>,
): Promise<{ scanned: number; coins: EmaSmcScreenerCoinResult[] }> {
  const tickers = await getAll24hrTickers(marketType);

  const eligible = tickers
    .filter(
      (ticker) =>
        isScannableSymbol(ticker.symbol) &&
        ticker.quoteVolume >= MIN_QUOTE_VOLUME,
    )
    .sort((a, b) => b.quoteVolume - a.quoteVolume);

  const candidates = eligible.slice(0, MAX_SCAN);

  const coins = await runPool(candidates, CONCURRENCY, (ticker) =>
    worker(ticker.symbol, ticker.priceChangePercent, ticker.quoteVolume),
  );

  return { scanned: candidates.length, coins };
}

export async function runEmaSmcScreener(
  marketType: MarketType = "futures",
  limit: number = RESULT_LIMIT,
): Promise<EmaSmcScreenerResponse> {
  return runStrategyScreener("ema_smc", marketType, limit);
}

export async function runStrategyScreener(
  strategyId: CustomStrategyId,
  marketType: MarketType = "futures",
  limit: number = RESULT_LIMIT,
): Promise<EmaSmcScreenerResponse> {
  const cacheKey = `${strategyId}:${marketType}:${limit}`;

  if (cache && cache.key === cacheKey && cache.expiresAt > Date.now()) {
    return cache.data;
  }

  const { scanned, coins: rawCoins } = await scanUniverse(
    marketType,
    strategyId === "lux_smc"
      ? (symbol, change, volume) =>
          scanLuxSmcSymbol(symbol, change, volume, marketType)
      : strategyId === "fq_v3"
        ? (symbol, change, volume) =>
            scanFqSymbol(symbol, change, volume, marketType)
        : (symbol, change, volume) =>
            scanSymbol(symbol, change, volume, marketType),
  );

  const coins = rawCoins
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .slice(0, limit);

  const response: EmaSmcScreenerResponse = {
    strategyId,
    scanned,
    marketType,
    updatedAt: new Date().toISOString(),
    coins,
  };

  cache = {
    key: cacheKey,
    data: response,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };

  return response;
}
