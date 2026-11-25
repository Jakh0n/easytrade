import { DEFAULT_COSTS } from "../backtest/cost-model";
import type { CrossSectionalBacktestConfig } from "../backtest/cross-sectional/types";
import { defaultVariants, runSweep } from "../backtest/cross-sectional/sweep";
import { resolveCrossSectionalConfig } from "../services/cross-sectional/index";
import type { Candle } from "../types/index";
import { seriesFromCloses } from "./helpers/candles";

const BARS = 40;

function linear(start: number, step: number): Candle[] {
  return seriesFromCloses(
    Array.from({ length: BARS }, (_unused, index) => start + index * step),
  );
}

function history() {
  return {
    candlesBySymbol: new Map([
      ["BTCUSDT", linear(100, 2)],
      ["ETHUSDT", linear(100, 1)],
      ["SOLUSDT", linear(100, -1)],
      ["ADAUSDT", linear(100, -2)],
    ]),
    fundingBySymbol: new Map(),
  };
}

function base(): CrossSectionalBacktestConfig {
  return {
    interval: "1h",
    marketType: "futures",
    initialEquity: 10_000,
    costs: DEFAULT_COSTS,
    strategy: resolveCrossSectionalConfig({
      lookbackBars: 5,
      skipRecentBars: 0,
      volatilityBars: 5,
      positionsPerLeg: 1,
      rebalanceEveryBars: 5,
    }),
    segments: 2,
  };
}

describe("runSweep", () => {
  it("runs every variant against the same history", () => {
    const result = runSweep({
      history: history(),
      base: base(),
      variants: [
        { label: "a", strategy: { lookbackBars: 5 } },
        { label: "b", strategy: { lookbackBars: 8 } },
      ],
    });

    expect(result.rows.map((row) => row.label)).toEqual(["a", "b"]);
    expect(result.symbols).toBe(4);
  });

  it("applies each variant on top of the base configuration", () => {
    const result = runSweep({
      history: history(),
      base: base(),
      variants: [{ label: "wide", strategy: { positionsPerLeg: 2 } }],
    });

    expect(result.rows[0]!.config.positionsPerLeg).toBe(2);
    expect(result.rows[0]!.config.rebalanceEveryBars).toBe(5);
  });

  it("includes buy-and-hold benchmarks for context", () => {
    const result = runSweep({
      history: history(),
      base: base(),
      variants: [{ label: "a", strategy: {} }],
    });

    expect(result.benchmarks.map((item) => item.label)).toEqual([
      "hold: teng ulush",
      "hold: BTCUSDT",
    ]);
  });

  it("offers a grid that varies each knob independently", () => {
    const variants = defaultVariants();
    const labels = variants.map((variant) => variant.label);

    expect(labels).toContain("faqat long");
    expect(labels).toContain("faqat short");
    expect(variants.every((variant) => Object.keys(variant.strategy).length === 1)).toBe(
      true,
    );
  });
});
