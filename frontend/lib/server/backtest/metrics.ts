import type {
  BacktestTrade,
  MetricsBucket,
  PerformanceMetrics,
} from "./types";

/**
 * Performance statistics.
 *
 * Win rate alone says nothing — a 70% win rate at 0.5R loses money. The numbers
 * that decide whether a strategy is tradeable are expectancy per trade, profit
 * factor, max drawdown and the longest losing streak (can you sit through it?).
 * `costDragR` is reported separately so the cost of execution is never hidden.
 */

const EMPTY_METRICS: PerformanceMetrics = {
  trades: 0,
  wins: 0,
  losses: 0,
  winRate: 0,
  avgR: 0,
  expectancyR: 0,
  medianR: 0,
  totalR: 0,
  grossTotalR: 0,
  costDragR: 0,
  profitFactor: 0,
  avgWinR: 0,
  avgLossR: 0,
  maxDrawdownR: 0,
  maxDrawdownPercent: 0,
  maxConsecutiveLosses: 0,
  avgHoldBars: 0,
  finalEquity: 0,
  returnPercent: 0,
};

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : sum(values) / values.length;
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function maxDrawdown(series: number[]): number {
  let peak = series[0] ?? 0;
  let worst = 0;

  for (const value of series) {
    peak = Math.max(peak, value);
    worst = Math.max(worst, peak - value);
  }

  return worst;
}

function longestLosingStreak(trades: BacktestTrade[]): number {
  let current = 0;
  let longest = 0;

  for (const trade of trades) {
    current = trade.win ? 0 : current + 1;
    longest = Math.max(longest, current);
  }

  return longest;
}

export function computeMetrics(
  trades: BacktestTrade[],
  initialEquity: number,
): PerformanceMetrics {
  if (trades.length === 0) {
    return { ...EMPTY_METRICS, finalEquity: initialEquity };
  }

  const netRs = trades.map((trade) => trade.netR);
  const wins = trades.filter((trade) => trade.win);
  const losses = trades.filter((trade) => !trade.win);
  const grossProfit = sum(wins.map((trade) => trade.netR));
  const grossLoss = Math.abs(sum(losses.map((trade) => trade.netR)));

  const cumulativeR: number[] = [];
  const equityCurve: number[] = [];
  let runningR = 0;
  let equity = initialEquity;

  for (const trade of trades) {
    runningR += trade.netR;
    cumulativeR.push(runningR);
    equity += trade.netPnl;
    equityCurve.push(equity);
  }

  const peakEquity = equityCurve.reduce(
    (peak, value) => Math.max(peak, value),
    initialEquity,
  );
  const equityDrawdown = maxDrawdown([initialEquity, ...equityCurve]);

  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: (wins.length / trades.length) * 100,
    avgR: mean(netRs),
    expectancyR: mean(netRs),
    medianR: median(netRs),
    totalR: runningR,
    grossTotalR: sum(trades.map((trade) => trade.grossR)),
    costDragR: sum(trades.map((trade) => trade.grossR - trade.netR)),
    profitFactor: grossLoss === 0 ? Infinity : grossProfit / grossLoss,
    avgWinR: mean(wins.map((trade) => trade.netR)),
    avgLossR: mean(losses.map((trade) => trade.netR)),
    maxDrawdownR: maxDrawdown([0, ...cumulativeR]),
    maxDrawdownPercent: peakEquity > 0 ? (equityDrawdown / peakEquity) * 100 : 0,
    maxConsecutiveLosses: longestLosingStreak(trades),
    avgHoldBars: mean(trades.map((trade) => trade.holdBars)),
    finalEquity: equity,
    returnPercent: ((equity - initialEquity) / initialEquity) * 100,
  };
}

/**
 * Splits trades into buckets and scores each one. This is what answers "does it
 * work in every market?" — a strategy with a positive blended expectancy but a
 * deeply negative range bucket does not work in every market, it just happened to
 * meet enough trending periods.
 */
export function bucketMetrics(
  trades: BacktestTrade[],
  initialEquity: number,
  keyOf: (trade: BacktestTrade) => string,
  labelOf: (key: string) => string,
): MetricsBucket[] {
  const groups = new Map<string, BacktestTrade[]>();

  for (const trade of trades) {
    const key = keyOf(trade);
    const bucket = groups.get(key) ?? [];
    bucket.push(trade);
    groups.set(key, bucket);
  }

  return Array.from(groups.entries())
    .map(([key, list]) => ({
      key,
      label: labelOf(key),
      metrics: computeMetrics(list, initialEquity),
    }))
    .sort((left, right) => right.metrics.trades - left.metrics.trades);
}
