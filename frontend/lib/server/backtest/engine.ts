import type { Candle, FundingRate } from "../types/index";
import { DEFAULT_COSTS, fillPrice, fundingPayment } from "./cost-model";
import { bucketMetrics, computeMetrics } from "./metrics";
import {
  closeAtEndOfData,
  openPosition,
  processBar,
  type ClosedPosition,
  type OpenPosition,
} from "./position-manager";
import {
  REGIME_LABELS,
  classifyRegimeSeries,
} from "../services/regime.service";
import type {
  BacktestConfig,
  BacktestReport,
  BacktestTrade,
  ManagementConfig,
  MarketRegime,
  SegmentReport,
  StrategyAdapterFactory,
  StrategySignal,
} from "./types";

/**
 * Event-driven backtest engine.
 *
 * One position at a time, entries at the close of the signalling bar, exits
 * resolved bar by bar with explicit costs. Everything the engine reports is
 * derived from simulated fills — there is no place where a target is assumed to
 * be reached or a cost quietly dropped.
 */

/**
 * Breakeven sits *above* the first scale-out target on purpose. With both at 1R
 * the stop tightens on the very bar the first leg fills, so the runner is flushed
 * out flat on the next pullback and every winner collapses to ~0.5R. Giving the
 * runner half an R of room past the first target is what lets it pay for the
 * losers.
 */
export const DEFAULT_MANAGEMENT: ManagementConfig = {
  breakevenAtR: 1.5,
  trailAfterR: 2,
  trailAtrMultiple: 2,
  maxHoldBars: 60,
  staleAfterBars: 20,
  staleMinR: 0.5,
};

/** Management that reproduces the old "stop or target, nothing else" behaviour. */
export const PASSIVE_MANAGEMENT: ManagementConfig = {
  breakevenAtR: null,
  trailAfterR: null,
  trailAtrMultiple: 2,
  maxHoldBars: 40,
  staleAfterBars: null,
  staleMinR: 0,
};

const REGIME_WARMUP_BARS = 250;

export interface RunEngineParams {
  candles: Candle[];
  funding: FundingRate[];
  config: BacktestConfig;
  createAdapter: StrategyAdapterFactory;
}

export function buildConfig(
  overrides: Partial<BacktestConfig> & Pick<BacktestConfig, "symbol" | "interval">,
): BacktestConfig {
  return {
    marketType: "futures",
    riskPercent: 1,
    initialEquity: 10_000,
    costs: DEFAULT_COSTS,
    management: DEFAULT_MANAGEMENT,
    lookbackWindow: 400,
    pessimisticIntrabar: true,
    segments: 4,
    maxNotionalLeverage: 10,
    minStopDistancePercent: 0.15,
    ...overrides,
  };
}

/**
 * Position size from the risk budget, capped so that an unusually tight stop
 * cannot imply an unreachable notional. When the cap bites, the trade simply
 * risks less than the target percent.
 */
function computeQuantity(
  equity: number,
  entryPrice: number,
  stopLoss: number,
  config: BacktestConfig,
): number {
  const riskPerUnit = Math.abs(entryPrice - stopLoss);

  if (riskPerUnit <= 0) {
    return 0;
  }

  const riskBudget = (equity * config.riskPercent) / 100;
  const byRisk = riskBudget / riskPerUnit;
  const byLeverage = (equity * config.maxNotionalLeverage) / entryPrice;

  return Math.min(byRisk, byLeverage);
}

function stopDistanceTooTight(
  price: number,
  stopLoss: number,
  config: BacktestConfig,
): boolean {
  const distancePercent = (Math.abs(price - stopLoss) / price) * 100;
  return (
    !Number.isFinite(distancePercent) ||
    distancePercent < config.minStopDistancePercent
  );
}

/**
 * Funding charged on a position for a single bar: every settlement whose
 * timestamp falls inside the bar, applied to the notional still open.
 */
function fundingForBar(
  position: OpenPosition,
  candle: Candle,
  settlements: FundingRate[],
  cursor: { index: number },
): number {
  if (settlements.length === 0) {
    return 0;
  }

  const notional = position.remainingQty * candle.open;
  let charge = 0;

  while (cursor.index < settlements.length) {
    const settlement = settlements[cursor.index]!;

    if (settlement.fundingTime > candle.closeTime) {
      break;
    }

    if (settlement.fundingTime >= candle.openTime) {
      charge += fundingPayment(position.side, notional, settlement.rate);
    }

    cursor.index += 1;
  }

  return charge;
}

function toTrade(
  position: OpenPosition,
  closed: ClosedPosition,
  equityBefore: number,
): BacktestTrade {
  const netPnl = closed.grossPnl - closed.fees - closed.funding;

  return {
    strategyId: position.strategyId,
    label: position.label,
    side: position.side,
    regime: position.regime,
    entryTime: position.entryTime,
    exitTime: closed.exitTime,
    entryPrice: position.entryPrice,
    exitPrice: closed.exitPrice,
    qty: position.qty,
    initialStop: position.initialStop,
    riskAmount: position.riskAmount,
    grossPnl: closed.grossPnl,
    fees: closed.fees,
    funding: closed.funding,
    netPnl,
    grossR: closed.grossPnl / position.riskAmount,
    netR: netPnl / position.riskAmount,
    win: netPnl > 0,
    holdBars: closed.exitIndex - position.openedIndex,
    exitReason: closed.exitReason,
    equityAfter: equityBefore + netPnl,
  };
}

function buildSegments(
  trades: BacktestTrade[],
  candles: Candle[],
  config: BacktestConfig,
): SegmentReport[] {
  const first = candles[0];
  const last = candles[candles.length - 1];

  if (!first || !last || config.segments < 1) {
    return [];
  }

  const span = last.closeTime - first.openTime;
  const sliceMs = span / config.segments;

  return Array.from({ length: config.segments }, (_unused, segment) => {
    const from = first.openTime + segment * sliceMs;
    const to = segment === config.segments - 1 ? last.closeTime : from + sliceMs;
    const inSegment = trades.filter(
      (trade) => trade.entryTime >= from && trade.entryTime < to,
    );

    return {
      index: segment + 1,
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      metrics: computeMetrics(inSegment, config.initialEquity),
    };
  });
}

export function runEngine({
  candles,
  funding,
  config,
  createAdapter,
}: RunEngineParams): BacktestReport {
  if (candles.length === 0) {
    throw new Error("Backtest uchun sham ma'lumotlari bo'sh");
  }

  const adapter = createAdapter(candles, config.marketType);
  const { regimes, atr } = classifyRegimeSeries(candles);
  const warmup = Math.max(adapter.warmupBars, REGIME_WARMUP_BARS);

  const trades: BacktestTrade[] = [];
  const fundingCursor = { index: 0 };
  let position: OpenPosition | null = null;
  let equity = config.initialEquity;

  for (let index = warmup; index < candles.length; index++) {
    const candle = candles[index]!;

    if (position) {
      const closed = processBar(
        position,
        {
          index,
          candle,
          atr: atr[index]!,
          fundingCharge: fundingForBar(position, candle, funding, fundingCursor),
        },
        {
          management: config.management,
          costs: config.costs,
          pessimisticIntrabar: config.pessimisticIntrabar,
        },
      );

      if (closed) {
        const trade = toTrade(position, closed, equity);
        trades.push(trade);
        equity = trade.equityAfter;
        position = null;
      }

      continue;
    }

    const barRegime: MarketRegime = regimes[index] ?? "unknown";
    const windowStart = Math.max(0, index - config.lookbackWindow + 1);
    const signal: StrategySignal | null = adapter.evaluate({
      index,
      candle,
      window: candles.slice(windowStart, index + 1),
      windowStart,
      windowIndex: index - windowStart,
      atr: atr[index]!,
      regime: barRegime,
    });

    if (!signal || stopDistanceTooTight(candle.close, signal.stopLoss, config)) {
      continue;
    }

    const entryFill = fillPrice(
      candle.close,
      signal.side,
      "open",
      config.costs.slippageBps,
    );
    const qty = computeQuantity(equity, entryFill, signal.stopLoss, config);

    if (qty <= 0) {
      continue;
    }

    position = openPosition({
      side: signal.side,
      strategyId: signal.strategyId,
      label: signal.label,
      regime: signal.regime ?? barRegime,
      openedIndex: index,
      entryTime: candle.closeTime,
      referencePrice: candle.close,
      qty,
      stopLoss: signal.stopLoss,
      takeProfits: signal.takeProfits,
      costs: config.costs,
    });
  }

  if (position) {
    const lastIndex = candles.length - 1;
    const closed = closeAtEndOfData(
      position,
      lastIndex,
      candles[lastIndex]!,
      config.costs,
    );
    const trade = toTrade(position, closed, equity);
    trades.push(trade);
    equity = trade.equityAfter;
  }

  const first = candles[0]!;
  const last = candles[candles.length - 1]!;

  return {
    symbol: config.symbol,
    interval: config.interval,
    marketType: config.marketType,
    strategy: { id: adapter.id, label: adapter.label },
    from: new Date(first.openTime).toISOString(),
    to: new Date(last.closeTime).toISOString(),
    candlesAnalyzed: candles.length,
    fundingSettlements: funding.length,
    overall: computeMetrics(trades, config.initialEquity),
    byRegime: bucketMetrics(
      trades,
      config.initialEquity,
      (trade) => trade.regime,
      (key) => REGIME_LABELS[key as MarketRegime] ?? key,
    ),
    byStrategy: bucketMetrics(
      trades,
      config.initialEquity,
      (trade) => trade.strategyId,
      (key) =>
        trades.find((trade) => trade.strategyId === key)?.label ?? key,
    ),
    bySide: bucketMetrics(
      trades,
      config.initialEquity,
      (trade) => trade.side,
      (key) => (key === "long" ? "Long" : "Short"),
    ),
    bySegment: buildSegments(trades, candles, config),
    trades,
    generatedAt: new Date().toISOString(),
  };
}
