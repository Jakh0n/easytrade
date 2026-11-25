import { getAll24hrTickers } from "../services/binance.service";
import { REGIME_LABELS } from "../services/regime.service";
import type { MarketRegime, MarketType } from "../types/index";
import { runEngine } from "./engine";
import { loadCandleHistory, loadFundingHistory } from "./history";
import { bucketMetrics, computeMetrics } from "./metrics";
import type {
  BacktestConfig,
  BacktestReport,
  BacktestTrade,
  MetricsBucket,
  PerformanceMetrics,
  StrategyAdapterFactory,
} from "./types";

/**
 * Multi-symbol evaluation.
 *
 * A strategy that is profitable on one pair over one period has proven nothing —
 * with enough symbols to choose from, some will look good by chance. Each symbol
 * is simulated independently and the trades are then pooled in R space, which is
 * the unit that stays comparable across pairs of very different price and
 * volatility. `symbolsProfitable` is the number that matters: an edge should show
 * up on most of the universe, not on a lucky handful.
 */

export interface PortfolioSymbolResult {
  symbol: string;
  report: BacktestReport;
}

export interface PortfolioReport {
  interval: string;
  marketType: MarketType;
  strategy: { id: string; label: string };
  from: string;
  to: string;
  symbols: string[];
  symbolsRequested: number;
  symbolsSkipped: Array<{ symbol: string; reason: string }>;
  symbolsProfitable: number;
  aggregate: PerformanceMetrics;
  bySymbol: MetricsBucket[];
  byRegime: MetricsBucket[];
  byPlaybook: MetricsBucket[];
  bySide: MetricsBucket[];
  perSymbol: PortfolioSymbolResult[];
  generatedAt: string;
}

export interface RunPortfolioParams {
  symbols: string[];
  interval: string;
  marketType: MarketType;
  from: number;
  to: number;
  withFunding: boolean;
  /** Built per symbol, so funding history can be baked into the adapter. */
  createAdapterFactory: (
    symbol: string,
    funding: Awaited<ReturnType<typeof loadFundingHistory>>,
  ) => StrategyAdapterFactory;
  buildSymbolConfig: (symbol: string) => BacktestConfig;
  onSymbolStart?: (symbol: string, position: number, total: number) => void;
}

/** Minimum bars for a run to be worth reporting at all. */
const MIN_CANDLES = 600;

/**
 * Established USDT perpetuals used as the default research universe.
 *
 * Ranking purely by 24h volume fills the list with freshly listed meme coins
 * whose volume spike is weeks old — they have no usable history and their
 * behaviour says nothing about a strategy's durability. A fixed set of assets
 * that have traded through both trending and ranging conditions is a far more
 * honest test bed.
 */
export const RESEARCH_UNIVERSE = [
  "BTCUSDT",
  "ETHUSDT",
  "BNBUSDT",
  "SOLUSDT",
  "XRPUSDT",
  "ADAUSDT",
  "DOGEUSDT",
  "AVAXUSDT",
  "LINKUSDT",
  "DOTUSDT",
  "LTCUSDT",
  "ATOMUSDT",
  "NEARUSDT",
  "FILUSDT",
  "AAVEUSDT",
  "INJUSDT",
  "OPUSDT",
  "ARBUSDT",
  "SUIUSDT",
  "TRXUSDT",
];

/**
 * Top USDT perpetuals by 24h quote volume, excluding stablecoin pairs and
 * leveraged tokens. Useful for exploration, but prefer `RESEARCH_UNIVERSE` when
 * judging whether a strategy has an edge.
 */
export async function topLiquidSymbols(
  count: number,
  marketType: MarketType = "futures",
): Promise<string[]> {
  const tickers = await getAll24hrTickers(marketType);
  const excluded = /(UP|DOWN|BULL|BEAR)USDT$/;
  const stablecoins = /^(USDC|FDUSD|TUSD|BUSD|DAI|EUR|USDP)USDT$/;

  return tickers
    .filter(
      (ticker) =>
        ticker.symbol.endsWith("USDT") &&
        !excluded.test(ticker.symbol) &&
        !stablecoins.test(ticker.symbol),
    )
    .sort((left, right) => right.quoteVolume - left.quoteVolume)
    .slice(0, count)
    .map((ticker) => ticker.symbol);
}

function pooledTrades(results: PortfolioSymbolResult[]): BacktestTrade[] {
  return results
    .flatMap((result) => result.report.trades)
    .sort((left, right) => left.exitTime - right.exitTime);
}

export async function runPortfolio(
  params: RunPortfolioParams,
): Promise<PortfolioReport> {
  const results: PortfolioSymbolResult[] = [];
  const skipped: Array<{ symbol: string; reason: string }> = [];

  for (const [position, symbol] of params.symbols.entries()) {
    params.onSymbolStart?.(symbol, position + 1, params.symbols.length);

    try {
      const candles = await loadCandleHistory({
        symbol,
        interval: params.interval,
        marketType: params.marketType,
        from: params.from,
        to: params.to,
      });

      if (candles.length < MIN_CANDLES) {
        skipped.push({
          symbol,
          reason: `tarix qisqa (${candles.length} sham)`,
        });
        continue;
      }

      const funding =
        params.marketType === "futures" && params.withFunding
          ? await loadFundingHistory(symbol, { from: params.from, to: params.to })
          : [];

      results.push({
        symbol,
        report: runEngine({
          candles,
          funding,
          config: params.buildSymbolConfig(symbol),
          createAdapter: params.createAdapterFactory(symbol, funding),
        }),
      });
    } catch (error) {
      skipped.push({
        symbol,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (results.length === 0) {
    throw new Error("Hech bir juftlik uchun natija olinmadi");
  }

  const trades = pooledTrades(results);
  const equityBase = params.buildSymbolConfig(results[0]!.symbol).initialEquity;

  return {
    interval: params.interval,
    marketType: params.marketType,
    strategy: results[0]!.report.strategy,
    from: results[0]!.report.from,
    to: results[0]!.report.to,
    symbols: results.map((result) => result.symbol),
    symbolsRequested: params.symbols.length,
    symbolsSkipped: skipped,
    symbolsProfitable: results.filter(
      (result) => result.report.overall.totalR > 0,
    ).length,
    aggregate: computeMetrics(trades, equityBase),
    bySymbol: results
      .map((result) => ({
        key: result.symbol,
        label: result.symbol,
        metrics: result.report.overall,
      }))
      .sort((left, right) => right.metrics.totalR - left.metrics.totalR),
    byRegime: bucketMetrics(
      trades,
      equityBase,
      (trade) => trade.regime,
      (key) => REGIME_LABELS[key as MarketRegime] ?? key,
    ),
    byPlaybook: bucketMetrics(
      trades,
      equityBase,
      (trade) => trade.strategyId,
      (key) => trades.find((trade) => trade.strategyId === key)?.label ?? key,
    ),
    bySide: bucketMetrics(
      trades,
      equityBase,
      (trade) => trade.side,
      (key) => (key === "long" ? "Long" : "Short"),
    ),
    perSymbol: results,
    generatedAt: new Date().toISOString(),
  };
}
