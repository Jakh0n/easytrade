import {
  calculateADXSeries,
  calculateATRSeries,
  calculateRSISeries,
} from "../indicators.series";
import { calculateEMA } from "../indicators.service";
import type { Candle } from "../../types/index";
import { logReturns, rollingLag1Autocorr } from "./metrics";
import type { CharacterFadeConfig, CharacterFadeSeries } from "./types";

export function buildCharacterFadeSeries(
  candles: Candle[],
  config: CharacterFadeConfig,
): CharacterFadeSeries {
  const closes = candles.map((candle) => candle.close);
  const returns = logReturns(closes);
  const autocorrOnReturns = rollingLag1Autocorr(returns, config.returnLookback);
  const autocorr = new Array<number>(candles.length).fill(NaN);
  for (let offset = 0; offset < autocorrOnReturns.length; offset++) {
    autocorr[offset + 1] = autocorrOnReturns[offset]!;
  }

  return {
    ema: calculateEMA(closes, config.emaPeriod),
    atr: calculateATRSeries(candles, config.atrPeriod),
    rsi: calculateRSISeries(closes, config.rsiPeriod),
    adx: calculateADXSeries(candles, config.adxPeriod).adx,
    autocorr,
    logReturns: returns,
  };
}
