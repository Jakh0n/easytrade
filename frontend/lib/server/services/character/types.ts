import type { StrategyChecklistItem } from "../../types/index";

export type CharacterSide = "long" | "short";

export interface CharacterFadeConfig {
  returnLookback: number;
  /** Rolling lag-1 autocorr must be at or below this (more negative = more reverting). */
  maxAutocorr: number;
  adxPeriod: number;
  maxAdx: number;
  emaPeriod: number;
  atrPeriod: number;
  rsiPeriod: number;
  stretchAtr: number;
  rsiOversold: number;
  rsiOverbought: number;
  stopLookback: number;
  stopAtrBuffer: number;
  minStopAtrMultiple: number;
  minRiskReward: number;
  fallbackRr: number;
}

export const DEFAULT_CHARACTER_FADE_CONFIG: CharacterFadeConfig = {
  returnLookback: 96,
  maxAutocorr: -0.01,
  adxPeriod: 14,
  maxAdx: 22,
  emaPeriod: 20,
  atrPeriod: 14,
  rsiPeriod: 14,
  stretchAtr: 1.8,
  rsiOversold: 30,
  rsiOverbought: 70,
  stopLookback: 5,
  stopAtrBuffer: 0.35,
  minStopAtrMultiple: 0.8,
  minRiskReward: 1.3,
  fallbackRr: 1.6,
};

export interface CoinCharacter {
  bars: number;
  volAnn: number;
  atrPct: number;
  lag1Autocorr: number;
  varianceRatio: number;
  meanAdx: number;
  chopShare: number;
  trendShare: number;
}

export interface CharacterFadeSeries {
  ema: number[];
  atr: number[];
  rsi: number[];
  adx: number[];
  autocorr: number[];
  logReturns: number[];
}

export interface CharacterFadeSignal {
  side: CharacterSide;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  score: number;
  checklist: StrategyChecklistItem[];
}

export interface CharacterFadeInput {
  index: number;
  close: number;
  high: number;
  low: number;
  series: CharacterFadeSeries;
  recentLows: number[];
  recentHighs: number[];
  config: CharacterFadeConfig;
  allowShort: boolean;
}
