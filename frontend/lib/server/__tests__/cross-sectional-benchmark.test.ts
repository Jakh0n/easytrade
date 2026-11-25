import { alignUniverse } from "../backtest/cross-sectional/align";
import { buildBenchmarks } from "../backtest/cross-sectional/benchmark";
import type { Candle } from "../types/index";
import { seriesFromCloses } from "./helpers/candles";

const BAR_MS = 3_600_000;
const INITIAL_EQUITY = 1_000;

function universeOf(entries: Array<[string, Candle[]]>) {
  return alignUniverse(new Map(entries));
}

function benchmarks(entries: Array<[string, Candle[]]>, startIndex = 0) {
  return buildBenchmarks({
    universe: universeOf(entries),
    startIndex,
    initialEquity: INITIAL_EQUITY,
    barMs: BAR_MS,
  });
}

describe("buildBenchmarks", () => {
  it("tracks an equal-weight hold of the whole universe", () => {
    // One symbol doubles, the other halves: an equal split ends where it started.
    const result = benchmarks([
      ["AAAUSDT", seriesFromCloses([100, 150, 200])],
      ["BBBUSDT", seriesFromCloses([100, 75, 50])],
    ]);

    const equalWeight = result.find((item) => item.label === "hold: teng ulush")!;

    expect(equalWeight.metrics.finalEquity).toBeCloseTo(INITIAL_EQUITY * 1.25, 6);
  });

  it("adds a single-asset hold when the symbol is in the universe", () => {
    const result = benchmarks([
      ["BTCUSDT", seriesFromCloses([100, 120, 140])],
      ["ETHUSDT", seriesFromCloses([100, 90, 80])],
    ]);

    const btc = result.find((item) => item.label === "hold: BTCUSDT")!;

    expect(btc.metrics.returnPercent).toBeCloseTo(40, 6);
  });

  it("omits the single-asset hold when that symbol is absent", () => {
    const result = benchmarks([["ETHUSDT", seriesFromCloses([100, 110])]]);

    expect(result.map((item) => item.label)).toEqual(["hold: teng ulush"]);
  });

  it("starts on the same bar the strategy starts on", () => {
    const result = benchmarks(
      [["BTCUSDT", seriesFromCloses([50, 100, 120, 140])]],
      1,
    );

    // Entry at 100 rather than 50, so the run before the start bar is excluded.
    expect(
      result.find((item) => item.label === "hold: BTCUSDT")!.metrics
        .returnPercent,
    ).toBeCloseTo(40, 6);
  });

  it("holds a symbol flat while it has no price yet", () => {
    const result = benchmarks([
      ["BTCUSDT", seriesFromCloses([100, 100, 100])],
      ["LATEUSDT", seriesFromCloses([100, 200], 1)],
    ]);

    const equalWeight = result.find((item) => item.label === "hold: teng ulush")!;

    // Only BTC is investable at bar 0, so the late listing contributes nothing.
    expect(equalWeight.metrics.returnPercent).toBeCloseTo(0, 6);
  });
});
