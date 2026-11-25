import type { StrategyChecklistItem } from "../../types/index";
import type {
  CharacterFadeConfig,
  CharacterFadeInput,
  CharacterFadeSignal,
} from "./types";

function item(
  label: string,
  passed: boolean,
  detail: string,
): StrategyChecklistItem {
  return { label, passed, detail };
}

function scoreOf(checklist: StrategyChecklistItem[]): number {
  const passed = checklist.filter((entry) => entry.passed).length;
  return Math.round((passed / checklist.length) * 100);
}

export function evaluateCharacterFade(
  input: CharacterFadeInput,
): CharacterFadeSignal | null {
  const { index, close, series, config, allowShort } = input;
  const ema = series.ema[index];
  const atr = series.atr[index];
  const rsi = series.rsi[index];
  const adx = series.adx[index];
  const autocorr = series.autocorr[index];

  if (
    !Number.isFinite(ema) ||
    !Number.isFinite(atr) ||
    !Number.isFinite(rsi) ||
    !Number.isFinite(adx) ||
    !Number.isFinite(autocorr) ||
    atr <= 0
  ) {
    return null;
  }

  const stretch = (close - ema!) / atr!;
  const reverting = autocorr! <= config.maxAutocorr;
  const quietTrend = adx! <= config.maxAdx;
  const stretchedDown = stretch <= -config.stretchAtr;
  const stretchedUp = stretch >= config.stretchAtr;
  const rsiLong = rsi! <= config.rsiOversold;
  const rsiShort = rsi! >= config.rsiOverbought;

  const wantLong = reverting && quietTrend && stretchedDown && rsiLong;
  const wantShort = reverting && quietTrend && stretchedUp && rsiShort && allowShort;

  if (!wantLong && !wantShort) {
    return null;
  }

  const side = wantLong ? "long" : "short";
  const structure =
    side === "long"
      ? Math.min(...input.recentLows)
      : Math.max(...input.recentHighs);
  const buffered =
    side === "long"
      ? structure - config.stopAtrBuffer * atr!
      : structure + config.stopAtrBuffer * atr!;
  const floor =
    side === "long"
      ? close - config.minStopAtrMultiple * atr!
      : close + config.minStopAtrMultiple * atr!;
  const stopLoss = side === "long" ? Math.min(buffered, floor) : Math.max(buffered, floor);
  const risk = Math.abs(close - stopLoss);
  if (risk <= 0) return null;

  const meanTarget = ema!;
  const meanReward = side === "long" ? meanTarget - close : close - meanTarget;
  const fallback =
    side === "long"
      ? close + risk * config.fallbackRr
      : close - risk * config.fallbackRr;
  const takeProfit =
    meanReward >= risk * config.minRiskReward ? meanTarget : fallback;
  const reward = side === "long" ? takeProfit - close : close - takeProfit;
  const riskReward = reward / risk;

  if (riskReward < config.minRiskReward) {
    return null;
  }

  const checklist = [
    item(
      "Mean-reverting character",
      reverting,
      `lag-1 autocorr ${autocorr!.toFixed(3)}`,
    ),
    item("ADX past (trend yo'q)", quietTrend, `ADX ${adx!.toFixed(1)}`),
    item(
      "EMA dan cho'zilgan",
      side === "long" ? stretchedDown : stretchedUp,
      `${stretch.toFixed(2)} ATR`,
    ),
    item(
      "RSI ekstremum",
      side === "long" ? rsiLong : rsiShort,
      `RSI ${rsi!.toFixed(1)}`,
    ),
    item("R:R", riskReward >= config.minRiskReward, `1:${riskReward.toFixed(1)}`),
  ];

  return {
    side,
    entryPrice: close,
    stopLoss,
    takeProfit,
    riskReward,
    score: scoreOf(checklist),
    checklist,
  };
}
