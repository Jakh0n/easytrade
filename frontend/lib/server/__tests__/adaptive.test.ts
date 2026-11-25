/** @jest-environment node */
import {
  DEFAULT_ADAPTIVE_CONFIG,
  blendedRiskReward,
  evaluateAdaptive,
} from "../services/adaptive/index";
import type {
  AdaptiveConfig,
  AdaptiveInput,
  AdaptiveSeries,
  HtfSnapshot,
} from "../services/adaptive/types";
import type { Candle, MarketRegime } from "../types/index";
import { makeCandle, type CandleShape } from "./helpers/candles";

const BAR_COUNT = 60;
const CURRENT = BAR_COUNT - 1;

interface SeriesValues {
  ema20: number;
  ema50: number;
  ema200: number;
  rsi: number;
  atr: number;
}

function constantSeries(
  length: number,
  values: SeriesValues,
  regimes: MarketRegime[],
): AdaptiveSeries {
  const fill = (value: number): number[] =>
    new Array<number>(length).fill(value);

  return {
    ema20: fill(values.ema20),
    ema50: fill(values.ema50),
    ema200: fill(values.ema200),
    rsi: fill(values.rsi),
    atr: fill(values.atr),
    regime: {
      regimes,
      adx: fill(30),
      plusDi: fill(30),
      minusDi: fill(10),
      atr: fill(values.atr),
      atrPercentile: fill(50),
      ema: fill(values.ema200),
    },
  };
}

function htf(regime: MarketRegime, adx = 30): HtfSnapshot {
  return {
    regime,
    adx,
    price: 100,
    ema200: 95,
    directionUp: regime !== "trend_down",
  };
}

interface ScenarioOptions {
  filler: CandleShape;
  pullback?: CandleShape;
  current: CandleShape;
  series: SeriesValues;
  regime: MarketRegime;
  fundingRate?: number | null;
  config?: Partial<AdaptiveConfig>;
}

function buildInput(options: ScenarioOptions): AdaptiveInput {
  const candles: Candle[] = Array.from({ length: BAR_COUNT }, (_unused, index) =>
    makeCandle(options.filler, index),
  );

  if (options.pullback) {
    for (let index = CURRENT - 3; index < CURRENT; index++) {
      candles[index] = makeCandle(options.pullback, index);
    }
  }

  candles[CURRENT] = makeCandle(options.current, CURRENT);

  return {
    candles,
    index: CURRENT,
    series: constantSeries(
      BAR_COUNT,
      options.series,
      new Array<MarketRegime>(BAR_COUNT).fill(options.regime),
    ),
    htf: htf(options.regime),
    fundingRate: options.fundingRate ?? null,
    marketType: "futures",
    config: { ...DEFAULT_ADAPTIVE_CONFIG, ...options.config },
  };
}

/** A textbook long pullback in a confirmed uptrend. */
function trendPullbackLong(
  overrides: Partial<ScenarioOptions> = {},
): AdaptiveInput {
  return buildInput({
    // Filler bars form the impulse leg that runs above the pullback zone.
    filler: { open: 100, high: 103, low: 99.5, close: 101 },
    pullback: { open: 100, high: 100.5, low: 98, close: 99 },
    current: { open: 99, high: 101.5, low: 98.8, close: 101 },
    series: { ema20: 100, ema50: 99, ema200: 95, rsi: 50, atr: 2 },
    regime: "trend_up",
    ...overrides,
  });
}

describe("blendedRiskReward", () => {
  it("weights each target by the share it closes", () => {
    const rr = blendedRiskReward(100, 98, [
      { price: 102, fraction: 0.5, label: "1R" },
      { price: 106, fraction: 0.5, label: "3R" },
    ]);

    expect(rr).toBeCloseTo(2);
  });

  it("is zero when there is no risk to measure against", () => {
    expect(
      blendedRiskReward(100, 100, [{ price: 102, fraction: 1, label: "TP" }]),
    ).toBe(0);
  });
});

describe("evaluateAdaptive regime gating", () => {
  it("takes a trend pullback when the higher timeframe confirms the trend", () => {
    const signal = evaluateAdaptive(trendPullbackLong());

    expect(signal).not.toBeNull();
    expect(signal!.side).toBe("long");
    expect(signal!.playbook).toBe("trend_pullback");
    expect(signal!.regime).toBe("trend_up");
    expect(signal!.stopLoss).toBeLessThan(signal!.entryPrice);
    expect(signal!.riskReward).toBeGreaterThanOrEqual(
      DEFAULT_ADAPTIVE_CONFIG.minRiskReward,
    );
    expect(signal!.targets).toHaveLength(2);
  });

  it("refuses to trade high-volatility chop", () => {
    const input = trendPullbackLong();
    input.htf = htf("volatile_chop", 14);

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("refuses to trade an unclassified regime", () => {
    const input = trendPullbackLong();
    input.htf = htf("unknown");

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("does nothing without higher-timeframe context", () => {
    const input = trendPullbackLong();
    input.htf = null;

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("skips markets too quiet to cover trading costs", () => {
    const input = trendPullbackLong();
    input.config = { ...input.config, minAtrPercent: 5 };

    expect(evaluateAdaptive(input)).toBeNull();
  });
});

describe("evaluateAdaptive playbook selection", () => {
  it("only runs the playbooks it is configured with", () => {
    const input = trendPullbackLong({
      config: { enabledPlaybooks: ["range_fade", "squeeze_breakout"] },
    });

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("fades a swept range boundary that closes back inside", () => {
    const signal = evaluateAdaptive(
      buildInput({
        filler: { open: 100, high: 110, low: 90, close: 100 },
        current: { open: 91, high: 92, low: 90.5, close: 91.5 },
        series: { ema20: 100, ema50: 100, ema200: 100, rsi: 40, atr: 2 },
        regime: "range",
      }),
    );

    expect(signal).not.toBeNull();
    expect(signal!.playbook).toBe("range_fade");
    expect(signal!.side).toBe("long");
    // The runner aims at the range midpoint.
    expect(signal!.targets[1]!.price).toBeCloseTo(100);
  });

  it("does not fade a boundary the price closed outside of", () => {
    const signal = evaluateAdaptive(
      buildInput({
        filler: { open: 100, high: 110, low: 90, close: 100 },
        current: { open: 91, high: 91.5, low: 88, close: 89 },
        series: { ema20: 100, ema50: 100, ema200: 100, rsi: 40, atr: 2 },
        regime: "range",
      }),
    );

    expect(signal).toBeNull();
  });

  it("takes a squeeze breakout only on an expansion bar", () => {
    const squeeze = (current: CandleShape): AdaptiveInput =>
      buildInput({
        filler: { open: 100, high: 100.6, low: 99.4, close: 100 },
        current,
        series: { ema20: 100, ema50: 100, ema200: 100, rsi: 55, atr: 1 },
        regime: "squeeze",
      });

    const expansion = evaluateAdaptive(
      squeeze({ open: 100.2, high: 102.4, low: 100.1, close: 102.2 }),
    );
    expect(expansion).not.toBeNull();
    expect(expansion!.playbook).toBe("squeeze_breakout");

    // Same break, but a narrow, weak bar: not a breakout.
    const weak = evaluateAdaptive(
      squeeze({ open: 100.5, high: 100.9, low: 100.4, close: 100.7 }),
    );
    expect(weak).toBeNull();
  });
});

describe("evaluateAdaptive entry quality filters", () => {
  it("requires a bar that closed inside the pullback zone, not just a wick", () => {
    // Wick dips into the zone but the bar closes back above EMA20.
    const input = trendPullbackLong({
      pullback: { open: 100.5, high: 101, low: 98, close: 100.8 },
    });

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("requires an impulse leg before the pullback", () => {
    const input = trendPullbackLong({
      filler: { open: 100, high: 100.4, low: 99.5, close: 100 },
    });

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("requires the entry bar to close in the trend's direction", () => {
    const input = trendPullbackLong({
      current: { open: 101, high: 101.2, low: 98.8, close: 99.2 },
    });

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("rejects an entry stretched too far beyond EMA50", () => {
    const input = trendPullbackLong({ config: { maxExtensionAtr: 0.5 } });

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("rejects a setup whose blended reward:risk is too small", () => {
    const input = trendPullbackLong({ config: { minRiskReward: 5 } });

    expect(evaluateAdaptive(input)).toBeNull();
  });

  it("rejects a setup needing an unreasonably wide stop", () => {
    const input = trendPullbackLong({ config: { maxStopPercent: 0.5 } });

    expect(evaluateAdaptive(input)).toBeNull();
  });
});

describe("evaluateAdaptive funding veto", () => {
  it("blocks longs while funding is expensive for longs", () => {
    expect(evaluateAdaptive(trendPullbackLong({ fundingRate: 0.001 }))).toBeNull();
  });

  it("allows longs while funding favours them", () => {
    expect(
      evaluateAdaptive(trendPullbackLong({ fundingRate: -0.001 })),
    ).not.toBeNull();
  });

  it("ignores funding when the rate is unknown", () => {
    expect(evaluateAdaptive(trendPullbackLong({ fundingRate: null }))).not.toBeNull();
  });
});
