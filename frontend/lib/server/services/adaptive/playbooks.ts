import type { StrategyChecklistItem } from "../../types/index";
import { highestHigh, lowestLow, rangeBounds } from "./series";
import type {
  AdaptiveSide,
  AdaptiveTarget,
  PlaybookContext,
  PlaybookResult,
} from "./types";

/**
 * One playbook per market regime.
 *
 * The point of routing by regime is that no single entry rule survives every
 * market: continuation entries need a trend to continue, mean-reversion entries
 * need a boundary to revert from, and breakout entries need compression to
 * expand out of. Each playbook here is deliberately narrow and refuses to fire
 * outside the conditions it was designed for.
 */

function item(
  label: string,
  passed: boolean,
  detail: string,
): StrategyChecklistItem {
  return { label, passed, detail };
}

function allPassed(checklist: StrategyChecklistItem[]): boolean {
  return checklist.every((entry) => entry.passed);
}

/** Structural stop plus an ATR buffer, widened when structure sits too close. */
function structuralStop(
  structureLevel: number,
  side: AdaptiveSide,
  price: number,
  atr: number,
  { stopAtrBuffer, minStopAtrMultiple }: PlaybookContext["config"],
): number {
  const buffered =
    side === "long"
      ? structureLevel - stopAtrBuffer * atr
      : structureLevel + stopAtrBuffer * atr;
  const floor =
    side === "long"
      ? price - minStopAtrMultiple * atr
      : price + minStopAtrMultiple * atr;

  return side === "long" ? Math.min(buffered, floor) : Math.max(buffered, floor);
}

function rMultipleTarget(
  price: number,
  stopLoss: number,
  side: AdaptiveSide,
  multiple: number,
): number {
  const risk = Math.abs(price - stopLoss);
  return side === "long" ? price + multiple * risk : price - multiple * risk;
}

/**
 * Scale-out plan: a fixed 1R first leg that pays for the trade, plus a runner
 * aimed at structure when structure is far enough away and at a fixed multiple
 * when it is not.
 */
function buildTargets(
  ctx: PlaybookContext,
  side: AdaptiveSide,
  stopLoss: number,
  structuralTarget: number | null,
  fallbackMultiple: number,
): AdaptiveTarget[] {
  const { price, config } = ctx;
  const risk = Math.abs(price - stopLoss);
  const minRunner = rMultipleTarget(price, stopLoss, side, 2);
  const fallback = rMultipleTarget(price, stopLoss, side, fallbackMultiple);

  const runnerReachesTwoR =
    structuralTarget !== null &&
    (side === "long"
      ? structuralTarget >= minRunner
      : structuralTarget <= minRunner);

  return [
    {
      price: rMultipleTarget(price, stopLoss, side, 1),
      fraction: config.firstTargetFraction,
      label: "1R — xarajatlarni yopadi",
    },
    {
      price: runnerReachesTwoR ? structuralTarget : fallback,
      fraction: 1 - config.firstTargetFraction,
      label: runnerReachesTwoR
        ? "Struktura darajasi"
        : `${fallbackMultiple}R runner`,
    },
  ].filter(() => risk > 0);
}

/**
 * Trend continuation: price dips into the EMA20–EMA50 zone against a confirmed
 * higher-timeframe trend, then closes back in the trend's direction.
 */
export function trendPullback(ctx: PlaybookContext): PlaybookResult | null {
  const { candles, index, candle, price, atr, ema20, ema50, rsi, htf, config } =
    ctx;

  if (htf.regime !== "trend_up" && htf.regime !== "trend_down") {
    return null;
  }

  const side: AdaptiveSide = htf.regime === "trend_up" ? "long" : "short";
  const isLong = side === "long";

  // A pullback needs a bar that actually *closed* inside the zone. Using only
  // the wick lets any ordinary bar in an uptrend qualify.
  const windowStart = Math.max(0, index - config.pullbackBars);
  let pulledBack = false;

  for (let i = windowStart; i < index; i++) {
    const bar = candles[i]!;

    pulledBack =
      pulledBack ||
      (isLong
        ? bar.close <= ema20 && bar.low <= ema50 + 0.5 * atr
        : bar.close >= ema20 && bar.high >= ema50 - 0.5 * atr);
  }

  // There must have been an impulse leg before the pullback, measured on the
  // bars leading up to the pullback window rather than including it.
  const impulseEnd = Math.max(0, windowStart - 1);
  const impulseThreshold = config.impulseAtrMultiple * atr;
  const hadImpulse = isLong
    ? highestHigh(candles, impulseEnd, config.swingLookback) >=
      ema20 + impulseThreshold
    : lowestLow(candles, impulseEnd, config.swingLookback) <=
      ema20 - impulseThreshold;

  const resuming = isLong
    ? price > ema20 && price > candle.open
    : price < ema20 && price < candle.open;
  const rsiHealthy = rsi >= config.trendRsiMin && rsi <= config.trendRsiMax;
  const extension = Math.abs(price - ema50) / atr;

  const checklist = [
    item(
      "HTF trend",
      true,
      `${isLong ? "Ko'tarilish" : "Tushish"} trendi, ADX ${htf.adx.toFixed(0)}`,
    ),
    item(
      "Impuls harakati bo'lgan",
      hadImpulse,
      hadImpulse
        ? `Pullback oldidan ${config.impulseAtrMultiple} ATR impuls bor`
        : "Qaytish uchun impuls yo'q",
    ),
    item(
      "EMA20-50 zonasida yopilgan sham",
      pulledBack,
      pulledBack
        ? "Narx pullback zonasida yopildi"
        : "Haqiqiy pullback bo'lmadi",
    ),
    item(
      "Trend yo'nalishida tiklanish",
      resuming,
      resuming ? "Sham EMA20 tomonida yopildi" : "Tasdiqlovchi sham yo'q",
    ),
    item(
      "RSI sog'lom oraliqda",
      rsiHealthy,
      `RSI ${rsi.toFixed(0)} (${config.trendRsiMin}-${config.trendRsiMax})`,
    ),
    item(
      "Narx cho'zilmagan",
      extension <= config.maxExtensionAtr,
      `EMA50 dan ${extension.toFixed(1)} ATR uzoqda`,
    ),
  ];

  if (!allPassed(checklist)) {
    return null;
  }

  const structure = isLong
    ? lowestLow(candles, index, config.swingLookback)
    : highestHigh(candles, index, config.swingLookback);
  const stopLoss = structuralStop(structure, side, price, atr, config);
  const structuralTarget = isLong
    ? highestHigh(candles, index, config.rangeLookback)
    : lowestLow(candles, index, config.rangeLookback);

  return {
    side,
    playbook: "trend_pullback",
    playbookLabel: "Trend pullback",
    stopLoss,
    targets: buildTargets(ctx, side, stopLoss, structuralTarget, 3),
    checklist,
    reason: `${isLong ? "LONG" : "SHORT"} — HTF trendda EMA20/50 pullback tugadi`,
  };
}

/**
 * Range mean-reversion: price sweeps a range boundary and closes back inside.
 * Only ever fires while the higher timeframe says there is no trend to fight.
 */
export function rangeFade(ctx: PlaybookContext): PlaybookResult | null {
  const { candles, index, candle, price, atr, rsi, htf, config } = ctx;

  if (htf.regime !== "range") {
    return null;
  }

  const bounds = rangeBounds(candles, index - 1, config.rangeLookback);

  if (!bounds || bounds.width < atr) {
    return null;
  }

  const edge = bounds.width * config.rangeEdgeFraction;
  const atLowEdge = candle.low <= bounds.low + edge;
  const atHighEdge = candle.high >= bounds.high - edge;

  if (atLowEdge === atHighEdge) {
    // Neither edge, or a bar spanning both — no clean boundary to fade.
    return null;
  }

  const side: AdaptiveSide = atLowEdge ? "long" : "short";
  const isLong = side === "long";

  const closedBackInside = isLong
    ? price > bounds.low && price > candle.open
    : price < bounds.high && price < candle.open;
  const rsiExtreme = isLong
    ? rsi <= config.rangeRsiLong
    : rsi >= config.rangeRsiShort;

  const checklist = [
    item("Range rejimi", true, `ADX ${htf.adx.toFixed(0)} — trend yo'q`),
    item(
      "Chegara sweep qilindi",
      true,
      isLong ? "Range pastiga tegdi" : "Range yuqorisiga tegdi",
    ),
    item(
      "Range ichida yopildi",
      closedBackInside,
      closedBackInside ? "Sweep rad etildi" : "Narx chegara tashqarisida qoldi",
    ),
    item(
      "RSI chekkada",
      rsiExtreme,
      `RSI ${rsi.toFixed(0)}`,
    ),
  ];

  if (!allPassed(checklist)) {
    return null;
  }

  const sweepExtreme = isLong
    ? Math.min(candle.low, bounds.low)
    : Math.max(candle.high, bounds.high);
  const stopLoss = structuralStop(sweepExtreme, side, price, atr, config);

  return {
    side,
    playbook: "range_fade",
    playbookLabel: "Range chegarasini fade",
    stopLoss,
    targets: [
      {
        price: rMultipleTarget(price, stopLoss, side, 1),
        fraction: config.firstTargetFraction,
        label: "1R — xarajatlarni yopadi",
      },
      {
        price: bounds.mid,
        fraction: 1 - config.firstTargetFraction,
        label: "Range o'rtasi",
      },
    ],
    checklist,
    reason: `${isLong ? "LONG" : "SHORT"} — range chegarasi sweep qilinib rad etildi`,
  };
}

/**
 * Squeeze breakout: after a low-volatility contraction, an expansion bar closes
 * beyond the compression range.
 */
export function squeezeBreakout(ctx: PlaybookContext): PlaybookResult | null {
  const { candles, index, candle, price, atr, htf, config } = ctx;

  if (htf.regime !== "squeeze") {
    return null;
  }

  const bounds = rangeBounds(candles, index - 1, config.rangeLookback);

  if (!bounds) {
    return null;
  }

  const brokeUp = price > bounds.high;
  const brokeDown = price < bounds.low;

  if (brokeUp === brokeDown) {
    return null;
  }

  const side: AdaptiveSide = brokeUp ? "long" : "short";
  const isLong = side === "long";
  const barRange = candle.high - candle.low;
  const expanded = barRange >= config.squeezeExpansionAtr * atr;
  const closedStrong = isLong
    ? price > candle.open && price >= candle.high - barRange * 0.35
    : price < candle.open && price <= candle.low + barRange * 0.35;

  const checklist = [
    item(
      "Siqilish rejimi",
      true,
      `Volatillik past — ADX ${htf.adx.toFixed(0)}`,
    ),
    item(
      "Daraja buzildi",
      true,
      isLong ? "Siqilish yuqorisi buzildi" : "Siqilish pasti buzildi",
    ),
    item(
      "Volatillik kengaydi",
      expanded,
      `Sham diapazoni ${(barRange / atr).toFixed(1)} ATR`,
    ),
    item(
      "Kuchli yopilish",
      closedStrong,
      closedStrong ? "Sham chekkasida yopildi" : "Yopilish kuchsiz",
    ),
  ];

  if (!allPassed(checklist)) {
    return null;
  }

  const stopLoss = structuralStop(
    isLong ? candle.low : candle.high,
    side,
    price,
    atr,
    config,
  );

  return {
    side,
    playbook: "squeeze_breakout",
    playbookLabel: "Siqilishdan breakout",
    stopLoss,
    targets: buildTargets(ctx, side, stopLoss, null, 3),
    checklist,
    reason: `${isLong ? "LONG" : "SHORT"} — siqilishdan keyin volatillik kengaydi`,
  };
}
