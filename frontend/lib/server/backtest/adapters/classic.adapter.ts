import {
  findSupportResistance,
  getVolumeStatus,
  calculateEMA,
} from "../../services/indicators.service";
import {
  calculateATRSeries,
  calculateRSISeries,
} from "../../services/indicators.series";
import { determineTrend } from "../../services/risk.service";
import { buildStrategyVerdict } from "../../services/strategy.service";
import type { Candle, MarketType } from "../../types/index";
import type {
  BarContext,
  StrategyAdapter,
  StrategyAdapterFactory,
  StrategySignal,
  TakeProfitLeg,
} from "../types";

/**
 * Adapter for the existing four-strategy engine in `strategy.service.ts`.
 *
 * All indicator series are computed once up front and handed to the strategy, so
 * the backtest stays linear in the number of bars instead of recomputing EMA and
 * RSI over a growing window on every candle.
 */

export type TakeProfitPlan = "single_2r" | "scaled_1r_2r" | "scaled_1r_3r";

export interface ClassicAdapterOptions {
  /**
   * How the strategy's single 2R target is turned into exit legs. Comparing
   * plans on identical entries isolates the effect of trade management.
   */
  takeProfitPlan: TakeProfitPlan;
}

const WARMUP_BARS = 250;
const SUPPORT_RESISTANCE_LOOKBACK = 30;

function buildTakeProfits(
  entry: number,
  stopLoss: number,
  side: "long" | "short",
  plan: TakeProfitPlan,
): TakeProfitLeg[] {
  const risk = Math.abs(entry - stopLoss);
  const target = (multiple: number): number =>
    side === "long" ? entry + multiple * risk : entry - multiple * risk;

  switch (plan) {
    case "scaled_1r_2r":
      return [
        { price: target(1), fraction: 0.5 },
        { price: target(2), fraction: 0.5 },
      ];
    case "scaled_1r_3r":
      return [
        { price: target(1), fraction: 0.5 },
        { price: target(3), fraction: 0.5 },
      ];
    default:
      return [{ price: target(2), fraction: 1 }];
  }
}

export function createClassicAdapterFactory(
  options: ClassicAdapterOptions = { takeProfitPlan: "single_2r" },
): StrategyAdapterFactory {
  return (candles: Candle[], marketType: MarketType): StrategyAdapter => {
    const closes = candles.map((candle) => candle.close);
    const ema50 = calculateEMA(closes, 50);
    const ema200 = calculateEMA(closes, 200);
    const rsi = calculateRSISeries(closes, 14);
    const atr = calculateATRSeries(candles, 14);

    return {
      id: `classic_${options.takeProfitPlan}`,
      label: `Klassik 4 strategiya (${options.takeProfitPlan})`,
      warmupBars: WARMUP_BARS,

      evaluate({
        index,
        window,
        windowStart,
        candle,
      }: BarContext): StrategySignal | null {
        const currentEma50 = ema50[index]!;
        const currentEma200 = ema200[index]!;
        const currentRsi = rsi[index]!;
        const currentAtr = atr[index]!;

        if (
          !Number.isFinite(currentEma50) ||
          !Number.isFinite(currentEma200) ||
          !Number.isFinite(currentRsi) ||
          !Number.isFinite(currentAtr)
        ) {
          return null;
        }

        const price = candle.close;
        const verdict = buildStrategyVerdict({
          candles: window,
          currentPrice: price,
          trend: determineTrend(currentEma50, currentEma200, price),
          marketType,
          indicators: {
            ema50: currentEma50,
            ema200: currentEma200,
            rsi: currentRsi,
            atr: currentAtr,
            ...findSupportResistance(window, SUPPORT_RESISTANCE_LOOKBACK),
            volumeStatus: getVolumeStatus(window),
          },
          series: {
            ema50: ema50.slice(windowStart, index + 1),
            ema200: ema200.slice(windowStart, index + 1),
            rsi: rsi.slice(windowStart, index + 1),
          },
        });

        if (verdict.verdict !== "enter" || verdict.side === null) {
          return null;
        }

        return {
          side: verdict.side,
          stopLoss: verdict.stopLoss,
          takeProfits: buildTakeProfits(
            price,
            verdict.stopLoss,
            verdict.side,
            options.takeProfitPlan,
          ),
          strategyId: verdict.strategy.type,
          label: verdict.strategy.label,
        };
      },
    };
  };
}
