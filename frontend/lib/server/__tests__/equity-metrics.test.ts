import {
  computeEquityMetrics,
  monthlyReturns,
  type EquityPoint,
} from "../backtest/equity-metrics";

const DAY_MS = 86_400_000;
const START = Date.UTC(2024, 0, 1);

function curve(equities: number[], barMs: number = DAY_MS): EquityPoint[] {
  return equities.map((equity, index) => ({
    time: START + index * barMs,
    equity,
  }));
}

describe("computeEquityMetrics", () => {
  it("returns a zeroed result for a curve too short to measure", () => {
    const metrics = computeEquityMetrics(curve([1_000]), DAY_MS);

    expect(metrics.bars).toBe(0);
    expect(metrics.sharpe).toBe(0);
    expect(metrics.finalEquity).toBe(1_000);
  });

  it("computes total return from the curve endpoints", () => {
    const metrics = computeEquityMetrics(curve([1_000, 1_100, 1_200]), DAY_MS);

    expect(metrics.returnPercent).toBeCloseTo(20, 10);
  });

  it("measures peak-to-trough drawdown, not end-of-run loss", () => {
    const metrics = computeEquityMetrics(
      curve([100, 120, 90, 130]),
      DAY_MS,
    );

    expect(metrics.maxDrawdownPercent).toBeCloseTo(25, 10);
  });

  it("measures how long the curve stayed below its peak", () => {
    const metrics = computeEquityMetrics(curve([100, 120, 90, 95, 130]), DAY_MS);

    // Peak at day 1, recovered at day 4.
    expect(metrics.maxDrawdownDays).toBeCloseTo(3, 10);
  });

  it("counts an unrecovered drawdown up to the last bar", () => {
    const metrics = computeEquityMetrics(curve([100, 120, 90, 95]), DAY_MS);

    expect(metrics.maxDrawdownDays).toBeCloseTo(2, 10);
  });

  it("treats a variance-free gain as an unbounded ratio, not a zero one", () => {
    const metrics = computeEquityMetrics(curve([100, 110, 121]), DAY_MS);

    expect(metrics.annualVolatilityPercent).toBeCloseTo(0, 8);
    expect(metrics.sharpe).toBe(Infinity);
    expect(metrics.sortino).toBe(Infinity);
  });

  it("reports zero ratios for a flat curve", () => {
    const metrics = computeEquityMetrics(curve([100, 100, 100]), DAY_MS);

    expect(metrics.sharpe).toBe(0);
    expect(metrics.sortino).toBe(0);
    expect(metrics.calmar).toBe(0);
  });

  it("annualises with the bar length it was given", () => {
    const equities = [100, 101, 99, 102, 103, 101, 104];
    const daily = computeEquityMetrics(curve(equities), DAY_MS);
    const hourly = computeEquityMetrics(
      curve(equities, 3_600_000),
      3_600_000,
    );

    // Same shape, denser bars: annualised volatility scales with sqrt(periods).
    expect(hourly.annualVolatilityPercent).toBeGreaterThan(
      daily.annualVolatilityPercent,
    );
    expect(hourly.sharpe).toBeCloseTo(daily.sharpe * Math.sqrt(24), 6);
  });

  it("ranks a smoother curve higher on Sortino than a choppier one", () => {
    const smooth = computeEquityMetrics(
      curve([100, 102, 101.5, 103, 104, 105]),
      DAY_MS,
    );
    const choppy = computeEquityMetrics(
      curve([100, 108, 96, 110, 97, 105]),
      DAY_MS,
    );

    expect(Number.isFinite(smooth.sortino)).toBe(true);
    expect(smooth.sortino).toBeGreaterThan(choppy.sortino);
  });

  it("shares of positive bars reflect the curve", () => {
    const metrics = computeEquityMetrics(curve([100, 101, 100, 102]), DAY_MS);

    expect(metrics.positiveBarShare).toBeCloseTo((2 / 3) * 100, 8);
  });
});

describe("monthlyReturns", () => {
  it("chains month-end equity into per-month returns", () => {
    const points: EquityPoint[] = [
      { time: Date.UTC(2024, 0, 1), equity: 100 },
      { time: Date.UTC(2024, 0, 31), equity: 110 },
      { time: Date.UTC(2024, 1, 15), equity: 121 },
      { time: Date.UTC(2024, 1, 29), equity: 99 },
    ];

    const months = monthlyReturns(points);

    expect(months.map((item) => item.month)).toEqual(["2024-01", "2024-02"]);
    expect(months[0]!.returnPercent).toBeCloseTo(10, 8);
    expect(months[1]!.returnPercent).toBeCloseTo(-10, 8);
  });

  it("returns nothing for a curve with a single point", () => {
    expect(monthlyReturns([{ time: START, equity: 100 }])).toEqual([]);
  });
});
