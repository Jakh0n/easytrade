/** @jest-environment node */
import { buildConfig, runEngine } from "../backtest/engine";
import type {
  BacktestConfig,
  StrategyAdapterFactory,
  StrategySignal,
} from "../backtest/types";
import type { Candle, FundingRate } from "../types/index";
import { flatSeries, makeCandle } from "./helpers/candles";

const WARMUP = 250;
const SIGNAL_INDEX = 255;

/**
 * Emits one long signal at a known bar so the engine's arithmetic can be
 * verified by hand instead of trusted.
 */
function stubAdapterFactory(signal: StrategySignal): StrategyAdapterFactory {
  return () => ({
    id: "stub",
    label: "Stub",
    warmupBars: WARMUP,
    evaluate: ({ index }) => (index === SIGNAL_INDEX ? signal : null),
  });
}

function scenario(after: Candle[]): Candle[] {
  const padding = flatSeries(SIGNAL_INDEX + 1, 100, 0.5);
  // Pin the signalling bar so entry arithmetic is exact in assertions.
  padding[SIGNAL_INDEX] = makeCandle(
    { open: 100, high: 100.5, low: 99.5, close: 100 },
    SIGNAL_INDEX,
  );
  return [...padding, ...after];
}

function config(overrides: Partial<BacktestConfig> = {}): BacktestConfig {
  return buildConfig({
    symbol: "BTCUSDT",
    interval: "1h",
    riskPercent: 1,
    initialEquity: 10_000,
    segments: 2,
    ...overrides,
  });
}

describe("runEngine", () => {
  it("rejects an empty candle set", () => {
    expect(() =>
      runEngine({
        candles: [],
        funding: [],
        config: config(),
        createAdapter: stubAdapterFactory({
          side: "long",
          stopLoss: 98,
          takeProfits: [{ price: 104, fraction: 1 }],
          strategyId: "test",
          label: "Test",
        }),
      }),
    ).toThrow(/bo'sh/);
  });

  it("sizes a trade from the risk budget and books the target net of costs", () => {
    const candles = scenario([
      makeCandle(
        { open: 100, high: 104.5, low: 99.5, close: 104.2 },
        SIGNAL_INDEX + 1,
      ),
    ]);

    const report = runEngine({
      candles,
      funding: [],
      config: config(),
      createAdapter: stubAdapterFactory({
        side: "long",
        stopLoss: 98,
        takeProfits: [{ price: 104, fraction: 1 }],
        strategyId: "trend_pullback",
        label: "Trend Pullback",
      }),
    });

    expect(report.trades).toHaveLength(1);
    const trade = report.trades[0]!;

    // 1% of 10 000 risked over a 2.02 stop distance after entry slippage.
    expect(trade.riskAmount).toBeCloseTo(100, 6);
    expect(trade.qty).toBeCloseTo(100 / 2.02, 6);
    expect(trade.entryPrice).toBeCloseTo(100.02);
    expect(trade.exitReason).toBe("target");
    expect(trade.grossR).toBeGreaterThan(trade.netR);
    expect(trade.netR).toBeCloseTo(1.935, 3);
    expect(trade.win).toBe(true);
    expect(report.overall.finalEquity).toBeCloseTo(10_000 + trade.netPnl, 6);
  });

  it("never risks more than the leverage cap allows on a very tight stop", () => {
    const candles = scenario([
      makeCandle(
        { open: 100, high: 100.6, low: 99.95, close: 100.5 },
        SIGNAL_INDEX + 1,
      ),
    ]);

    const report = runEngine({
      candles,
      funding: [],
      config: config({ maxNotionalLeverage: 5, minStopDistancePercent: 0.1 }),
      createAdapter: stubAdapterFactory({
        side: "long",
        stopLoss: 99.85,
        takeProfits: [{ price: 100.5, fraction: 1 }],
        strategyId: "test",
        label: "Test",
      }),
    });

    const trade = report.trades[0]!;

    expect(trade.qty * trade.entryPrice).toBeCloseTo(10_000 * 5, -2);
    // Capped size means the trade risked less than the 1% budget, never more.
    expect(trade.riskAmount).toBeLessThan(100);
  });

  it("skips signals whose stop is unrealistically close to price", () => {
    const candles = scenario([
      makeCandle(
        { open: 100, high: 101, low: 99.9, close: 100.5 },
        SIGNAL_INDEX + 1,
      ),
    ]);

    const report = runEngine({
      candles,
      funding: [],
      config: config({ minStopDistancePercent: 0.5 }),
      createAdapter: stubAdapterFactory({
        side: "long",
        stopLoss: 99.9,
        takeProfits: [{ price: 101, fraction: 1 }],
        strategyId: "test",
        label: "Test",
      }),
    });

    expect(report.trades).toHaveLength(0);
    expect(report.overall.finalEquity).toBe(10_000);
  });

  it("charges funding to a long that sits through a settlement", () => {
    const entryBar = SIGNAL_INDEX + 1;
    const candles = scenario([
      makeCandle({ open: 100, high: 101, low: 99.5, close: 100.5 }, entryBar),
      makeCandle({ open: 100.5, high: 104.5, low: 100, close: 104.2 }, entryBar + 1),
    ]);

    const holdingBar = candles[entryBar]!;
    const funding: FundingRate[] = [
      { fundingTime: holdingBar.openTime + 10, rate: 0.001 },
    ];

    const report = runEngine({
      candles,
      funding,
      config: config(),
      createAdapter: stubAdapterFactory({
        side: "long",
        stopLoss: 98,
        takeProfits: [{ price: 104, fraction: 1 }],
        strategyId: "test",
        label: "Test",
      }),
    });

    const trade = report.trades[0]!;

    expect(report.fundingSettlements).toBe(1);
    expect(trade.funding).toBeGreaterThan(0);
    expect(trade.netPnl).toBeCloseTo(trade.grossPnl - trade.fees - trade.funding, 6);
  });

  it("liquidates a still-open position when the data runs out", () => {
    const candles = scenario([
      makeCandle(
        { open: 100, high: 101, low: 99.5, close: 100.5 },
        SIGNAL_INDEX + 1,
      ),
    ]);

    const report = runEngine({
      candles,
      funding: [],
      config: config(),
      createAdapter: stubAdapterFactory({
        side: "long",
        stopLoss: 98,
        takeProfits: [{ price: 130, fraction: 1 }],
        strategyId: "test",
        label: "Test",
      }),
    });

    expect(report.trades).toHaveLength(1);
    expect(report.trades[0]!.exitReason).toBe("end_of_data");
  });

  it("buckets results by regime, strategy, side and time segment", () => {
    const candles = scenario([
      makeCandle(
        { open: 100, high: 104.5, low: 99.5, close: 104.2 },
        SIGNAL_INDEX + 1,
      ),
    ]);

    const report = runEngine({
      candles,
      funding: [],
      config: config(),
      createAdapter: stubAdapterFactory({
        side: "long",
        stopLoss: 98,
        takeProfits: [{ price: 104, fraction: 1 }],
        strategyId: "trend_pullback",
        label: "Trend Pullback",
      }),
    });

    expect(report.byStrategy[0]!.label).toBe("Trend Pullback");
    expect(report.bySide[0]!.label).toBe("Long");
    expect(report.byRegime).toHaveLength(1);
    expect(report.bySegment).toHaveLength(2);
    expect(
      report.bySegment.reduce((total, segment) => total + segment.metrics.trades, 0),
    ).toBe(1);
  });

  it("holds only one position at a time", () => {
    const candles = scenario(
      Array.from({ length: 10 }, (_unused, offset) =>
        makeCandle(
          { open: 100, high: 100.4, low: 99.6, close: 100 },
          SIGNAL_INDEX + 1 + offset,
        ),
      ),
    );

    // A stub that would signal on every bar if the engine let it.
    const alwaysLong: StrategyAdapterFactory = () => ({
      id: "always",
      label: "Always",
      warmupBars: WARMUP,
      evaluate: () => ({
        side: "long",
        stopLoss: 98,
        takeProfits: [{ price: 130, fraction: 1 }],
        strategyId: "test",
        label: "Test",
      }),
    });

    const report = runEngine({
      candles,
      funding: [],
      config: config({
        management: {
          breakevenAtR: null,
          trailAfterR: null,
          trailAtrMultiple: 2,
          maxHoldBars: 2,
          staleAfterBars: null,
          staleMinR: 0,
        },
      }),
      createAdapter: alwaysLong,
    });

    // 11 bars after warmup, closed every 2 bars — sequential, never stacked.
    expect(report.trades.length).toBeLessThanOrEqual(6);
    expect(report.trades.length).toBeGreaterThan(1);

    for (let i = 1; i < report.trades.length; i++) {
      expect(report.trades[i]!.entryTime).toBeGreaterThan(
        report.trades[i - 1]!.exitTime - 1,
      );
    }
  });
});
