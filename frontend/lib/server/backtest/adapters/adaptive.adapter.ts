import {
  DEFAULT_ADAPTIVE_CONFIG,
  buildAdaptiveSeries,
  evaluateAdaptive,
  htfSnapshotFor,
} from "../../services/adaptive/index";
import type { AdaptiveConfig } from "../../services/adaptive/types";
import { aggregateCandles } from "../../services/resample.service";
import type { Candle, FundingRate, MarketType } from "../../types/index";
import type {
  StrategyAdapter,
  StrategyAdapterFactory,
  StrategySignal,
} from "../types";

/**
 * Plugs the regime-adaptive strategy into the backtest engine.
 *
 * The higher timeframe is aggregated from the entry timeframe rather than
 * fetched separately, so the strategy can only ever read higher-timeframe
 * candles that had already closed at the moment of the entry bar.
 */

export interface AdaptiveAdapterOptions {
  /** Higher-timeframe bucket size in milliseconds (e.g. 4h for 1h entries). */
  htfBucketMs: number;
  funding?: FundingRate[];
  config?: Partial<AdaptiveConfig>;
}

/** Higher-timeframe bars needed before its regime reading is trustworthy. */
const HTF_WARMUP_BARS = 250;
const MIN_BASE_WARMUP = 250;

/**
 * Funding rate in force at each base bar: the most recent settlement at or
 * before the bar's close. Built in one pass so the lookup stays O(1) per bar.
 */
function alignFundingToBars(
  candles: Candle[],
  funding: FundingRate[],
): Array<number | null> {
  const aligned = new Array<number | null>(candles.length).fill(null);
  let cursor = 0;
  let current: number | null = null;

  for (let i = 0; i < candles.length; i++) {
    const closeTime = candles[i]!.closeTime;

    while (cursor < funding.length && funding[cursor]!.fundingTime <= closeTime) {
      current = funding[cursor]!.rate;
      cursor += 1;
    }

    aligned[i] = current;
  }

  return aligned;
}

function resolveWarmup(closedIndexForBase: number[]): number {
  const firstUsable = closedIndexForBase.findIndex(
    (htfIndex) => htfIndex >= HTF_WARMUP_BARS,
  );

  return firstUsable === -1
    ? Number.MAX_SAFE_INTEGER
    : Math.max(firstUsable, MIN_BASE_WARMUP);
}

export function createAdaptiveAdapterFactory(
  options: AdaptiveAdapterOptions,
): StrategyAdapterFactory {
  const config: AdaptiveConfig = {
    ...DEFAULT_ADAPTIVE_CONFIG,
    ...options.config,
  };

  return (candles: Candle[], marketType: MarketType): StrategyAdapter => {
    const series = buildAdaptiveSeries(candles);
    const higherTimeframe = aggregateCandles(candles, options.htfBucketMs);
    const higherSeries = buildAdaptiveSeries(higherTimeframe.candles);
    const fundingByBar = alignFundingToBars(candles, options.funding ?? []);

    return {
      id: "adaptive",
      label: "Adaptiv (rejim bo'yicha)",
      warmupBars: resolveWarmup(higherTimeframe.closedIndexForBase),

      evaluate({ index }): StrategySignal | null {
        const signal = evaluateAdaptive({
          candles,
          index,
          series,
          htf: htfSnapshotFor(index, higherTimeframe, higherSeries),
          fundingRate: fundingByBar[index] ?? null,
          marketType,
          config,
        });

        if (!signal) {
          return null;
        }

        return {
          side: signal.side,
          stopLoss: signal.stopLoss,
          takeProfits: signal.targets.map((target) => ({
            price: target.price,
            fraction: target.fraction,
          })),
          strategyId: signal.playbook,
          label: signal.playbookLabel,
          regime: signal.regime,
        };
      },
    };
  };
}
