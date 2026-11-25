import {
  DEFAULT_CHARACTER_FADE_CONFIG,
  buildCharacterFadeSeries,
  evaluateCharacterFade,
  type CharacterFadeConfig,
} from "../../services/character";
import type { MarketType } from "../../types/index";
import type {
  StrategyAdapter,
  StrategyAdapterFactory,
  StrategySignal,
} from "../types";

const WARMUP_BARS = 250;

export function createCharacterFadeAdapterFactory(
  overrides: Partial<CharacterFadeConfig> = {},
): StrategyAdapterFactory {
  const config = { ...DEFAULT_CHARACTER_FADE_CONFIG, ...overrides };

  return (candles, marketType: MarketType): StrategyAdapter => {
    const series = buildCharacterFadeSeries(candles, config);
    const allowShort = marketType === "futures";

    return {
      id: "character_fade",
      label: "Character fade (mean-reversion)",
      warmupBars: WARMUP_BARS,
      evaluate({ index, candle }): StrategySignal | null {
        const from = Math.max(0, index - config.stopLookback + 1);
        const window = candles.slice(from, index + 1);
        const signal = evaluateCharacterFade({
          index,
          close: candle.close,
          high: candle.high,
          low: candle.low,
          series,
          recentLows: window.map((item) => item.low),
          recentHighs: window.map((item) => item.high),
          config,
          allowShort,
        });

        if (!signal) return null;

        return {
          side: signal.side,
          stopLoss: signal.stopLoss,
          takeProfits: [{ price: signal.takeProfit, fraction: 1 }],
          strategyId: "character_fade",
          label: signal.side === "long" ? "Fade discount" : "Fade premium",
        };
      },
    };
  };
}
