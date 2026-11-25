import { DEFAULT_COSTS } from "../backtest/cost-model";
import { runCrossSectional } from "../backtest/cross-sectional/engine";
import type { CrossSectionalBacktestConfig } from "../backtest/cross-sectional/types";
import type { CostConfig } from "../backtest/types";
import { resolveCrossSectionalConfig } from "../services/cross-sectional/index";
import type { CrossSectionalConfig } from "../services/cross-sectional/types";
import type { Candle, FundingRate } from "../types/index";
import { seriesFromCloses } from "./helpers/candles";

const BARS = 30;
const BAR_MS = 3_600_000;
const START_TIME = Date.UTC(2024, 0, 1);
const INITIAL_EQUITY = 10_000;

const ZERO_COSTS: CostConfig = {
  takerFeeRate: 0,
  makerFeeRate: 0,
  slippageBps: 0,
  fallbackFundingRate: 0,
};

function strategy(overrides: Partial<CrossSectionalConfig> = {}) {
  return resolveCrossSectionalConfig({
    lookbackBars: 5,
    skipRecentBars: 0,
    volatilityBars: 5,
    positionsPerLeg: 1,
    rebalanceEveryBars: 5,
    grossLeverage: 1,
    weighting: "equal",
    exposure: "market_neutral",
    minAbsScore: 0,
    riskAdjusted: false,
    ...overrides,
  });
}

function backtestConfig(
  overrides: Partial<CrossSectionalBacktestConfig> = {},
): CrossSectionalBacktestConfig {
  return {
    interval: "1h",
    marketType: "futures",
    initialEquity: INITIAL_EQUITY,
    costs: ZERO_COSTS,
    strategy: strategy(),
    segments: 2,
    ...overrides,
  };
}

function linear(start: number, step: number): Candle[] {
  return seriesFromCloses(
    Array.from({ length: BARS }, (_unused, index) => start + index * step),
  );
}

/** Same percentage path for every symbol, only the price level differs. */
function compounding(start: number, rate: number): Candle[] {
  return seriesFromCloses(
    Array.from({ length: BARS }, (_unused, index) => start * (1 + rate) ** index),
  );
}

/** Leaders and laggards that stay in the same order all the way through. */
function divergentUniverse(): Map<string, Candle[]> {
  return new Map([
    ["LEAD", linear(100, 2)],
    ["MILD", linear(100, 1)],
    ["SOFT", linear(100, -1)],
    ["LAG", linear(100, -2)],
  ]);
}

function run(
  candlesBySymbol: Map<string, Candle[]>,
  config: CrossSectionalBacktestConfig = backtestConfig(),
  fundingBySymbol: Map<string, FundingRate[]> = new Map(),
) {
  return runCrossSectional({ candlesBySymbol, fundingBySymbol, config });
}

describe("runCrossSectional", () => {
  it("rejects an empty universe", () => {
    expect(() => run(new Map())).toThrow(/juftliklar bo'sh/);
  });

  it("rejects a universe with less history than the warmup needs", () => {
    expect(() =>
      run(new Map([["LEAD", linear(100, 1).slice(0, 5)]])),
    ).toThrow(/Yetarli tarix yo'q/);
  });

  it("rebalances on schedule from the first tradeable bar", () => {
    const report = run(divergentUniverse());

    // Warmup ends at bar 6; the loop then rebalances at bars 7, 12, 17, 22, 27.
    expect(report.rebalances).toBe(5);
    expect(report.rebalancesSkipped).toBe(0);
    expect(report.rebalanceLog[0]!.time).toBe(START_TIME + 7 * BAR_MS);
    expect(report.bars).toBe(BARS - 6);
  });

  it("holds the leader long and the laggard short", () => {
    const report = run(divergentUniverse());

    expect(report.rebalanceLog[0]!.longs).toEqual(["LEAD"]);
    expect(report.rebalanceLog[0]!.shorts).toEqual(["LAG"]);
  });

  it("profits from the spread on both legs", () => {
    const report = run(divergentUniverse());

    expect(report.metrics.finalEquity).toBeGreaterThan(INITIAL_EQUITY);
    expect(report.byLeg.every((leg) => leg.netPnl > 0)).toBe(true);
  });

  it("attributes the result to the symbols it actually held", () => {
    const report = run(divergentUniverse());
    const held = report.bySymbol.filter(
      (item) => item.barsHeldLong + item.barsHeldShort > 0,
    );

    expect(held.map((item) => item.symbol).sort()).toEqual(["LAG", "LEAD"]);
    expect(
      report.bySymbol.find((item) => item.symbol === "LEAD")!.barsHeldShort,
    ).toBe(0);
    expect(
      report.bySymbol.find((item) => item.symbol === "LAG")!.barsHeldLong,
    ).toBe(0);
  });

  it("nets out to zero when every symbol moves identically", () => {
    // This is the whole premise: a matched book has no market exposure, so a
    // universe that rises together must produce no profit and no loss.
    const report = run(
      new Map([
        ["A", compounding(100, 0.01)],
        ["B", compounding(50, 0.01)],
        ["C", compounding(200, 0.01)],
        ["D", compounding(25, 0.01)],
      ]),
    );

    expect(report.metrics.finalEquity).toBeCloseTo(INITIAL_EQUITY, 6);
  });

  it("charges fees and slippage on the notional it turns over", () => {
    const free = run(divergentUniverse());
    const costed = run(
      divergentUniverse(),
      backtestConfig({ costs: DEFAULT_COSTS }),
    );

    const rate = DEFAULT_COSTS.takerFeeRate + DEFAULT_COSTS.slippageBps / 10_000;

    expect(costed.totalFees).toBeCloseTo(costed.totalTurnover * rate, 6);
    expect(costed.metrics.finalEquity).toBeLessThan(free.metrics.finalEquity);
    // Fees shrink equity, which shrinks the next target book, so turnover is
    // slightly lower too rather than identical.
    expect(costed.totalTurnover).toBeLessThan(free.totalTurnover);
    expect(costed.totalTurnover).toBeGreaterThan(free.totalTurnover * 0.99);
  });

  it("charges funding to the long leg while the rate is positive", () => {
    const settlements: FundingRate[] = [10, 18, 26].map((bar) => ({
      fundingTime: START_TIME + bar * BAR_MS,
      rate: 0.001,
    }));

    const free = run(divergentUniverse());
    const funded = run(
      divergentUniverse(),
      backtestConfig(),
      new Map([["LEAD", settlements]]),
    );

    expect(funded.totalFunding).toBeGreaterThan(0);
    expect(funded.metrics.finalEquity).toBeLessThan(free.metrics.finalEquity);
    expect(
      funded.byLeg.find((leg) => leg.leg === "long")!.funding,
    ).toBeGreaterThan(0);
    expect(funded.byLeg.find((leg) => leg.leg === "short")!.funding).toBe(0);
  });

  it("pays funding to the short leg while the rate is positive", () => {
    const settlements: FundingRate[] = [
      { fundingTime: START_TIME + 10 * BAR_MS, rate: 0.001 },
    ];

    const report = run(
      divergentUniverse(),
      backtestConfig(),
      new Map([["LAG", settlements]]),
    );

    expect(report.totalFunding).toBeLessThan(0);
    expect(report.byLeg.find((leg) => leg.leg === "short")!.funding).toBeLessThan(
      0,
    );
  });

  it("stays flat when the universe is smaller than the book it needs", () => {
    const report = run(
      divergentUniverse(),
      backtestConfig({ strategy: strategy({ positionsPerLeg: 3 }) }),
    );

    expect(report.rebalances).toBe(0);
    expect(report.rebalancesSkipped).toBe(5);
    expect(report.metrics.finalEquity).toBe(INITIAL_EQUITY);
    expect(report.rebalanceLog[0]!.skipReason).toBe("universe_too_small");
  });

  it("keeps a long-only book fully invested on one side", () => {
    const report = run(
      divergentUniverse(),
      backtestConfig({ strategy: strategy({ exposure: "long_only" }) }),
    );

    expect(report.rebalanceLog[0]!.shorts).toEqual([]);
    expect(report.byLeg.find((leg) => leg.leg === "short")!.grossPnl).toBe(0);
  });

  it("splits the run into comparable time segments", () => {
    const report = run(divergentUniverse());

    expect(report.bySegment).toHaveLength(2);
    expect(report.bySegment.every((segment) => segment.metrics.bars > 0)).toBe(
      true,
    );
  });

  it("scales exposure with gross leverage", () => {
    const single = run(divergentUniverse());
    const double = run(
      divergentUniverse(),
      backtestConfig({ strategy: strategy({ grossLeverage: 2 }) }),
    );

    expect(double.totalTurnover).toBeGreaterThan(single.totalTurnover * 1.9);
    expect(double.metrics.finalEquity - INITIAL_EQUITY).toBeGreaterThan(
      (single.metrics.finalEquity - INITIAL_EQUITY) * 1.9,
    );
  });
});
