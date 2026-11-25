/** @jest-environment node */
import { bucketMetrics, computeMetrics } from "../backtest/metrics";
import type { BacktestTrade, MarketRegime } from "../backtest/types";

function trade(
  netR: number,
  overrides: Partial<BacktestTrade> = {},
): BacktestTrade {
  const riskAmount = 100;
  const netPnl = netR * riskAmount;

  return {
    strategyId: "trend_pullback",
    label: "Trend Pullback",
    side: "long",
    regime: "trend_up",
    entryTime: 0,
    exitTime: 1,
    entryPrice: 100,
    exitPrice: 100 + netR,
    qty: 1,
    initialStop: 99,
    riskAmount,
    grossPnl: netPnl + 5,
    fees: 5,
    funding: 0,
    netPnl,
    grossR: netR + 0.05,
    netR,
    win: netPnl > 0,
    holdBars: 10,
    exitReason: netR > 0 ? "target" : "stop",
    equityAfter: 0,
    ...overrides,
  };
}

describe("computeMetrics", () => {
  it("returns a zeroed report with the starting equity when there are no trades", () => {
    const metrics = computeMetrics([], 10_000);

    expect(metrics.trades).toBe(0);
    expect(metrics.finalEquity).toBe(10_000);
    expect(metrics.returnPercent).toBe(0);
  });

  it("computes expectancy, profit factor and win rate", () => {
    const metrics = computeMetrics([trade(2), trade(-1), trade(2), trade(-1)], 10_000);

    expect(metrics.trades).toBe(4);
    expect(metrics.winRate).toBe(50);
    expect(metrics.expectancyR).toBeCloseTo(0.5);
    expect(metrics.totalR).toBeCloseTo(2);
    expect(metrics.profitFactor).toBeCloseTo(2);
    expect(metrics.avgWinR).toBeCloseTo(2);
    expect(metrics.avgLossR).toBeCloseTo(-1);
  });

  it("reports the worst peak-to-trough run, not just the final result", () => {
    const metrics = computeMetrics(
      [trade(1), trade(-1), trade(-1), trade(3)],
      10_000,
    );

    expect(metrics.totalR).toBeCloseTo(2);
    expect(metrics.maxDrawdownR).toBeCloseTo(2);
    expect(metrics.maxConsecutiveLosses).toBe(2);
  });

  it("counts drawdown from the starting equity when the first trades lose", () => {
    const metrics = computeMetrics([trade(-1), trade(-1)], 10_000);

    expect(metrics.maxDrawdownR).toBeCloseTo(2);
    expect(metrics.maxDrawdownPercent).toBeCloseTo(2);
    expect(metrics.finalEquity).toBeCloseTo(9_800);
    expect(metrics.returnPercent).toBeCloseTo(-2);
  });

  it("separates the cost drag from the gross result", () => {
    const metrics = computeMetrics([trade(1), trade(1)], 10_000);

    expect(metrics.grossTotalR).toBeCloseTo(2.1);
    expect(metrics.totalR).toBeCloseTo(2);
    expect(metrics.costDragR).toBeCloseTo(0.1);
  });

  it("treats an unbroken winning run as an infinite profit factor", () => {
    expect(computeMetrics([trade(1)], 10_000).profitFactor).toBe(Infinity);
  });

  it("reports the median alongside the mean so outliers are visible", () => {
    const metrics = computeMetrics([trade(-1), trade(-1), trade(10)], 10_000);

    expect(metrics.expectancyR).toBeCloseTo(8 / 3);
    expect(metrics.medianR).toBeCloseTo(-1);
  });
});

describe("bucketMetrics", () => {
  it("scores each regime separately and sorts by sample size", () => {
    const regimeOf = (regime: MarketRegime): Partial<BacktestTrade> => ({ regime });
    const buckets = bucketMetrics(
      [
        trade(2, regimeOf("trend_up")),
        trade(2, regimeOf("trend_up")),
        trade(-1, regimeOf("range")),
      ],
      10_000,
      (item) => item.regime,
      (key) => key,
    );

    expect(buckets.map((bucket) => bucket.key)).toEqual(["trend_up", "range"]);
    expect(buckets[0]!.metrics.expectancyR).toBeCloseTo(2);
    expect(buckets[1]!.metrics.expectancyR).toBeCloseTo(-1);
  });
});
