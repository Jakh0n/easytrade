import { evaluateCharacterFade } from "../services/character/fade";
import { lag1Autocorr, varianceRatio } from "../services/character/metrics";
import { DEFAULT_CHARACTER_FADE_CONFIG } from "../services/character/types";

describe("character metrics", () => {
  it("marks an alternating path as mean-reverting", () => {
    const returns = [0.02, -0.02, 0.02, -0.02, 0.02, -0.02, 0.02, -0.02];
    expect(lag1Autocorr(returns)).toBeLessThan(0);
    expect(varianceRatio(returns)).toBeLessThan(1);
  });

  it("marks a one-way path as trending", () => {
    const returns = [0.01, 0.015, 0.021, 0.028, 0.036, 0.045, 0.055, 0.066];
    expect(lag1Autocorr(returns)).toBeGreaterThan(0);
    expect(varianceRatio(returns)).toBeGreaterThan(1);
  });
});

describe("character fade", () => {
  const config = DEFAULT_CHARACTER_FADE_CONFIG;

  function seriesAt(close: number, extras: {
    ema: number;
    atr: number;
    rsi: number;
    adx: number;
    autocorr: number;
  }) {
    return {
      ema: [extras.ema],
      atr: [extras.atr],
      rsi: [extras.rsi],
      adx: [extras.adx],
      autocorr: [extras.autocorr],
      logReturns: [],
    };
  }

  it("fades a stretched oversold bar when the coin is reverting", () => {
    const signal = evaluateCharacterFade({
      index: 0,
      close: 90,
      high: 92,
      low: 89,
      series: seriesAt(90, {
        ema: 100,
        atr: 4,
        rsi: 24,
        adx: 16,
        autocorr: -0.08,
      }),
      recentLows: [89, 90],
      recentHighs: [92, 93],
      config,
      allowShort: true,
    });

    expect(signal).not.toBeNull();
    expect(signal?.side).toBe("long");
    expect(signal!.stopLoss).toBeLessThan(90);
    expect(signal!.takeProfit).toBeGreaterThan(90);
  });

  it("refuses a stretch when the path is still trending", () => {
    const signal = evaluateCharacterFade({
      index: 0,
      close: 90,
      high: 92,
      low: 89,
      series: seriesAt(90, {
        ema: 100,
        atr: 4,
        rsi: 24,
        adx: 16,
        autocorr: 0.12,
      }),
      recentLows: [89],
      recentHighs: [92],
      config,
      allowShort: true,
    });

    expect(signal).toBeNull();
  });
});
