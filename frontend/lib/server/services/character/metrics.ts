import {
  calculateADXSeries,
  calculateATRSeries,
} from "../indicators.series";
import { classifyRegimeSeries } from "../regime.service";
import type { Candle } from "../../types/index";
import type { CoinCharacter } from "./types";

function mean(values: number[]): number {
  if (values.length === 0) return NaN;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function variance(values: number[]): number {
  if (values.length < 2) return NaN;
  const avg = mean(values);
  let sum = 0;
  for (const value of values) {
    const delta = value - avg;
    sum += delta * delta;
  }
  return sum / (values.length - 1);
}

export function logReturns(closes: number[]): number[] {
  const returns: number[] = [];
  for (let index = 1; index < closes.length; index++) {
    const previous = closes[index - 1]!;
    const current = closes[index]!;
    if (previous <= 0 || current <= 0) continue;
    returns.push(Math.log(current / previous));
  }
  return returns;
}

/** Pearson correlation between consecutive returns. Negative ⇒ mean-reverting. */
export function lag1Autocorr(returns: number[]): number {
  if (returns.length < 3) return NaN;

  const left = returns.slice(0, -1);
  const right = returns.slice(1);
  const meanLeft = mean(left);
  const meanRight = mean(right);
  let numerator = 0;
  let denLeft = 0;
  let denRight = 0;

  for (let index = 0; index < left.length; index++) {
    const dx = left[index]! - meanLeft;
    const dy = right[index]! - meanRight;
    numerator += dx * dy;
    denLeft += dx * dx;
    denRight += dy * dy;
  }

  const denom = Math.sqrt(denLeft * denRight);
  return denom === 0 ? 0 : numerator / denom;
}

/**
 * Two-period variance ratio. Below 1 the path is more reverting than a
 * random walk; above 1 it trends.
 */
export function varianceRatio(returns: number[]): number {
  if (returns.length < 4) return NaN;

  const twoBar: number[] = [];
  for (let index = 1; index < returns.length; index++) {
    twoBar.push(returns[index]! + returns[index - 1]!);
  }

  const singleVar = variance(returns);
  const pairedVar = variance(twoBar);
  if (!Number.isFinite(singleVar) || singleVar <= 0) return NaN;
  return pairedVar / (2 * singleVar);
}

export function rollingLag1Autocorr(
  returns: number[],
  lookback: number,
): number[] {
  const series = new Array<number>(returns.length).fill(NaN);

  for (let end = lookback; end <= returns.length; end++) {
    series[end - 1] = lag1Autocorr(returns.slice(end - lookback, end));
  }

  return series;
}

const HOURS_PER_YEAR = 24 * 365;

export function measureCoinCharacter(candles: Candle[]): CoinCharacter {
  const closes = candles.map((candle) => candle.close);
  const returns = logReturns(closes);
  const atr = calculateATRSeries(candles, 14);
  const { adx } = calculateADXSeries(candles, 14);
  const { regimes } = classifyRegimeSeries(candles);

  const atrPcts: number[] = [];
  for (let index = 0; index < candles.length; index++) {
    const value = atr[index]!;
    const close = closes[index]!;
    if (Number.isFinite(value) && close > 0) {
      atrPcts.push((value / close) * 100);
    }
  }

  const validAdx = adx.filter((value) => Number.isFinite(value));
  const knownRegimes = regimes.filter((regime) => regime !== "unknown");
  const chopCount = knownRegimes.filter(
    (regime) => regime === "range" || regime === "volatile_chop",
  ).length;
  const trendCount = knownRegimes.filter(
    (regime) => regime === "trend_up" || regime === "trend_down",
  ).length;

  const vol = Math.sqrt(variance(returns));

  return {
    bars: candles.length,
    volAnn: Number.isFinite(vol) ? vol * Math.sqrt(HOURS_PER_YEAR) : NaN,
    atrPct: mean(atrPcts),
    lag1Autocorr: lag1Autocorr(returns),
    varianceRatio: varianceRatio(returns),
    meanAdx: mean(validAdx),
    chopShare: knownRegimes.length === 0 ? NaN : chopCount / knownRegimes.length,
    trendShare: knownRegimes.length === 0 ? NaN : trendCount / knownRegimes.length,
  };
}
