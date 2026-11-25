import type { Candle } from "../../types/index";
import {
  DEFAULT_LUX_SMC_CONFIG,
  type EqualLevel,
  type FairValueGapZone,
  type LuxSmcConfig,
  type LuxSmcSnapshot,
  type LuxSmcTradeSetup,
  type ObRetestSignal,
  type OrderBlockZone,
  type SmcBias,
  type StructureEvent,
  type StructureScope,
  type TrailingExtremes,
  type ValueZone,
} from "./types";

const BULLISH_LEG = 1;
const BEARISH_LEG = 0;

interface PivotState {
  currentLevel: number | null;
  lastLevel: number | null;
  crossed: boolean;
  barIndex: number;
  barTime: number;
}

interface MutableOrderBlock {
  high: number;
  low: number;
  time: number;
  barIndex: number;
  bias: SmcBias;
  signalled: boolean;
}

function emptyPivot(): PivotState {
  return {
    currentLevel: null,
    lastLevel: null,
    crossed: false,
    barIndex: 0,
    barTime: 0,
  };
}

function trueRange(candle: Candle, prevClose: number | null): number {
  const range = candle.high - candle.low;
  if (prevClose === null) return range;
  return Math.max(
    range,
    Math.abs(candle.high - prevClose),
    Math.abs(candle.low - prevClose),
  );
}

function isPivotHigh(candles: Candle[], index: number, size: number): boolean {
  const pivotIndex = index - size;
  if (pivotIndex < 0) return false;
  const pivotHigh = candles[pivotIndex]!.high;
  for (let offset = pivotIndex + 1; offset <= index; offset++) {
    if (candles[offset]!.high >= pivotHigh) return false;
  }
  return true;
}

function isPivotLow(candles: Candle[], index: number, size: number): boolean {
  const pivotIndex = index - size;
  if (pivotIndex < 0) return false;
  const pivotLow = candles[pivotIndex]!.low;
  for (let offset = pivotIndex + 1; offset <= index; offset++) {
    if (candles[offset]!.low <= pivotLow) return false;
  }
  return true;
}

function crossover(prev: number, current: number, level: number): boolean {
  return prev <= level && current > level;
}

function crossunder(prev: number, current: number, level: number): boolean {
  return prev >= level && current < level;
}

function classifyZone(price: number, trailing: TrailingExtremes): ValueZone {
  const mid = (trailing.top + trailing.bottom) / 2;
  const band = Math.abs(trailing.top - trailing.bottom) * 0.025;
  if (price > mid + band) return "premium";
  if (price < mid - band) return "discount";
  return "equilibrium";
}

const STOP_BUFFER = 0.1;
const FALLBACK_RR = 2.5;
const MIN_RR = 2;

export function zoneAllowsSide(
  type: "buy" | "sell",
  zone: ValueZone | null,
): boolean {
  if (!zone) return false;
  if (type === "buy") return zone === "discount" || zone === "equilibrium";
  return zone === "premium" || zone === "equilibrium";
}

function buildTradeSetup(
  signal: ObRetestSignal,
  close: number,
  trailing: TrailingExtremes | null,
  swingTrend: SmcBias | null,
): LuxSmcTradeSetup | null {
  const range = Math.max(signal.high - signal.low, close * 0.001);
  const buffer = range * STOP_BUFFER;
  const stopLoss =
    signal.type === "buy" ? signal.low - buffer : signal.high + buffer;

  if (signal.type === "buy" && stopLoss >= close) return null;
  if (signal.type === "sell" && stopLoss <= close) return null;

  const risk = Math.abs(close - stopLoss);
  if (risk <= 0) return null;

  const liquidity = signal.type === "buy" ? trailing?.top : trailing?.bottom;
  let takeProfit =
    signal.type === "buy"
      ? close + risk * FALLBACK_RR
      : close - risk * FALLBACK_RR;

  if (liquidity !== undefined) {
    const reward = signal.type === "buy" ? liquidity - close : close - liquidity;
    if (reward >= risk * MIN_RR) {
      takeProfit = liquidity;
    }
  }

  const reward = signal.type === "buy" ? takeProfit - close : close - takeProfit;
  const riskReward = reward / risk;
  const zone = trailing ? classifyZone(close, trailing) : null;

  return {
    barIndex: signal.barIndex,
    time: signal.time,
    type: signal.type,
    scope: signal.scope,
    high: signal.high,
    low: signal.low,
    stopLoss,
    takeProfit,
    riskReward,
    zone,
    swingTrend,
  };
}

function findExtremeIndex(
  values: number[],
  from: number,
  to: number,
  mode: "max" | "min",
): number | null {
  if (to <= from) return null;
  let bestIndex = from;
  let best = values[from]!;
  for (let index = from + 1; index < to; index++) {
    const value = values[index]!;
    if (mode === "max" ? value > best : value < best) {
      best = value;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function storeOrderBlock(
  blocks: MutableOrderBlock[],
  parsedHighs: number[],
  parsedLows: number[],
  times: number[],
  pivotIndex: number,
  currentIndex: number,
  bias: SmcBias,
  maxOrderBlocks: number,
): void {
  const extremeIndex =
    bias === "bearish"
      ? findExtremeIndex(parsedHighs, pivotIndex, currentIndex, "max")
      : findExtremeIndex(parsedLows, pivotIndex, currentIndex, "min");

  if (extremeIndex === null) return;

  blocks.unshift({
    high: parsedHighs[extremeIndex]!,
    low: parsedLows[extremeIndex]!,
    time: times[extremeIndex]!,
    barIndex: extremeIndex,
    bias,
    signalled: false,
  });

  if (blocks.length > maxOrderBlocks) {
    blocks.pop();
  }
}

function detectStructure(
  pivot: PivotState,
  trend: { bias: SmcBias | null },
  candle: Candle,
  prevClose: number,
  index: number,
  scope: StructureScope,
  direction: SmcBias,
  extraCondition: boolean,
  parsedHighs: number[],
  parsedLows: number[],
  times: number[],
  blocks: MutableOrderBlock[],
  structures: StructureEvent[],
  maxOrderBlocks: number,
): void {
  if (!extraCondition || pivot.currentLevel === null || pivot.crossed) return;

  const level = pivot.currentLevel;
  const broken =
    direction === "bullish"
      ? crossover(prevClose, candle.close, level)
      : crossunder(prevClose, candle.close, level);

  if (!broken) return;

  const kind =
    direction === "bullish"
      ? trend.bias === "bearish"
        ? "choch"
        : "bos"
      : trend.bias === "bullish"
        ? "choch"
        : "bos";

  pivot.crossed = true;
  trend.bias = direction;
  structures.push({
    kind,
    bias: direction,
    scope,
    level,
    barIndex: index,
    time: candle.openTime,
  });
  storeOrderBlock(
    blocks,
    parsedHighs,
    parsedLows,
    times,
    pivot.barIndex,
    index,
    direction,
    maxOrderBlocks,
  );
}

function updatePivot(
  pivot: PivotState,
  level: number,
  barIndex: number,
  barTime: number,
): void {
  pivot.lastLevel = pivot.currentLevel;
  pivot.currentLevel = level;
  pivot.crossed = false;
  pivot.barIndex = barIndex;
  pivot.barTime = barTime;
}

function checkSignals(
  blocks: MutableOrderBlock[],
  candle: Candle,
  index: number,
  scope: StructureScope,
  useClose: boolean,
  signals: ObRetestSignal[],
  setups: LuxSmcTradeSetup[],
  trailing: TrailingExtremes | null,
  swingTrend: SmcBias | null,
): void {
  for (const block of blocks) {
    if (block.signalled) continue;

    const touched = useClose
      ? candle.close <= block.high && candle.close >= block.low
      : candle.low <= block.high && candle.high >= block.low;

    if (!touched) continue;

    block.signalled = true;
    const signal: ObRetestSignal = {
      type: block.bias === "bullish" ? "buy" : "sell",
      scope,
      high: block.high,
      low: block.low,
      barIndex: index,
      time: candle.openTime,
    };
    signals.push(signal);

    const setup = buildTradeSetup(signal, candle.close, trailing, swingTrend);
    if (setup) setups.push(setup);
  }
}

function mitigateBlocks(
  blocks: MutableOrderBlock[],
  candle: Candle,
  mitigation: LuxSmcConfig["obMitigation"],
): MutableOrderBlock[] {
  const bearishSource = mitigation === "close" ? candle.close : candle.high;
  const bullishSource = mitigation === "close" ? candle.close : candle.low;

  return blocks.filter((block) => {
    if (block.bias === "bearish" && bearishSource > block.high) return false;
    if (block.bias === "bullish" && bullishSource < block.low) return false;
    return true;
  });
}

function mitigateGaps(
  gaps: FairValueGapZone[],
  candle: Candle,
): FairValueGapZone[] {
  return gaps.filter((gap) => {
    if (gap.bias === "bullish" && candle.low < gap.bottom) return false;
    if (gap.bias === "bearish" && candle.high > gap.top) return false;
    return true;
  });
}

function detectFairValueGap(
  candles: Candle[],
  index: number,
): FairValueGapZone | null {
  if (index < 2) return null;

  const current = candles[index]!;
  const previous = candles[index - 1]!;
  const twoBack = candles[index - 2]!;

  if (current.low > twoBack.high && previous.close > twoBack.high) {
    return {
      bias: "bullish",
      top: current.low,
      bottom: twoBack.high,
      barIndex: index,
      time: current.openTime,
    };
  }

  if (current.high < twoBack.low && previous.close < twoBack.low) {
    return {
      bias: "bearish",
      top: twoBack.low,
      bottom: current.high,
      barIndex: index,
      time: current.openTime,
    };
  }

  return null;
}

function updateLeg(currentLeg: number, newHigh: boolean, newLow: boolean): number {
  if (newHigh) return BEARISH_LEG;
  if (newLow) return BULLISH_LEG;
  return currentLeg;
}

/**
 * Smart Money Concepts snapshot: swing/internal BOS-CHoCH, order blocks,
 * first-touch retest signals, EQH/EQL, FVG, and premium/discount.
 *
 * Public SMC playbook (BOS/CHoCH, order blocks, FVG). The original overlay
 * this analysis follows is LuxAlgo Smart Money Concepts, CC BY-NC-SA 4.0.
 */
export function analyzeLuxSmc(
  candles: Candle[],
  config: Partial<LuxSmcConfig> = {},
): LuxSmcSnapshot {
  const settings: LuxSmcConfig = { ...DEFAULT_LUX_SMC_CONFIG, ...config };

  if (candles.length < settings.internalSize + 3) {
    return {
      swingTrend: null,
      internalTrend: null,
      structures: [],
      orderBlocks: [],
      signals: [],
      setups: [],
      equalLevels: [],
      fairValueGaps: [],
      trailing: null,
      zone: null,
    };
  }

  const parsedHighs: number[] = [];
  const parsedLows: number[] = [];
  const times: number[] = [];
  const trueRanges: number[] = [];
  let rangeSum = 0;

  const swingHigh = emptyPivot();
  const swingLow = emptyPivot();
  const internalHigh = emptyPivot();
  const internalLow = emptyPivot();
  const equalHigh = emptyPivot();
  const equalLow = emptyPivot();

  const swingTrend: { bias: SmcBias | null } = { bias: null };
  const internalTrend: { bias: SmcBias | null } = { bias: null };

  let swingOrderBlocks: MutableOrderBlock[] = [];
  let internalOrderBlocks: MutableOrderBlock[] = [];
  const structures: StructureEvent[] = [];
  const signals: ObRetestSignal[] = [];
  const setups: LuxSmcTradeSetup[] = [];
  const equalLevels: EqualLevel[] = [];
  let fairValueGaps: FairValueGapZone[] = [];

  let swingLeg = BEARISH_LEG;
  let internalLeg = BEARISH_LEG;
  let equalLeg = BEARISH_LEG;

  const trailingRef: { value: TrailingExtremes | null } = { value: null };
  let atr = 0;

  for (let index = 0; index < candles.length; index++) {
    const candle = candles[index]!;
    const prevClose = index > 0 ? candles[index - 1]!.close : null;
    const range = candle.high - candle.low;
    const tr = trueRange(candle, prevClose);
    trueRanges.push(tr);
    rangeSum += tr;

    if (trueRanges.length <= settings.atrPeriod) {
      atr = rangeSum / trueRanges.length;
    } else {
      atr = (atr * (settings.atrPeriod - 1) + tr) / settings.atrPeriod;
    }

    const volatility =
      settings.obFilter === "atr"
        ? atr
        : index === 0
          ? tr
          : rangeSum / index;
    const highVolatility = range >= 2 * volatility && volatility > 0;

    parsedHighs.push(highVolatility ? candle.low : candle.high);
    parsedLows.push(highVolatility ? candle.high : candle.low);
    times.push(candle.openTime);

    const applyPivots = (
      size: number,
      highPivot: PivotState,
      lowPivot: PivotState,
      currentLeg: number,
      mode: "structure" | "equal",
    ): number => {
      const newHigh = isPivotHigh(candles, index, size);
      const newLow = isPivotLow(candles, index, size);
      const nextLeg = updateLeg(currentLeg, newHigh, newLow);
      const changed = nextLeg !== currentLeg;
      if (!changed) return nextLeg;

      const pivotIndex = index - size;
      const pivotCandle = candles[pivotIndex]!;

      if (nextLeg === BULLISH_LEG) {
        if (
          mode === "equal" &&
          lowPivot.currentLevel !== null &&
          atr > 0 &&
          Math.abs(lowPivot.currentLevel - pivotCandle.low) <
            settings.equalThreshold * atr
        ) {
          equalLevels.push({
            kind: "eql",
            level: pivotCandle.low,
            barIndex: pivotIndex,
            time: pivotCandle.openTime,
          });
        }

        updatePivot(lowPivot, pivotCandle.low, pivotIndex, pivotCandle.openTime);

        if (mode === "structure" && size === settings.swingSize) {
          trailingRef.value = {
            top: trailingRef.value?.top ?? pivotCandle.low,
            bottom: pivotCandle.low,
            topTime: trailingRef.value?.topTime ?? pivotCandle.openTime,
            bottomTime: pivotCandle.openTime,
          };
        }
      } else {
        if (
          mode === "equal" &&
          highPivot.currentLevel !== null &&
          atr > 0 &&
          Math.abs(highPivot.currentLevel - pivotCandle.high) <
            settings.equalThreshold * atr
        ) {
          equalLevels.push({
            kind: "eqh",
            level: pivotCandle.high,
            barIndex: pivotIndex,
            time: pivotCandle.openTime,
          });
        }

        updatePivot(highPivot, pivotCandle.high, pivotIndex, pivotCandle.openTime);

        if (mode === "structure" && size === settings.swingSize) {
          trailingRef.value = {
            top: pivotCandle.high,
            bottom: trailingRef.value?.bottom ?? pivotCandle.high,
            topTime: pivotCandle.openTime,
            bottomTime: trailingRef.value?.bottomTime ?? pivotCandle.openTime,
          };
        }
      }

      return nextLeg;
    };

    swingLeg = applyPivots(
      settings.swingSize,
      swingHigh,
      swingLow,
      swingLeg,
      "structure",
    );
    internalLeg = applyPivots(
      settings.internalSize,
      internalHigh,
      internalLow,
      internalLeg,
      "structure",
    );
    equalLeg = applyPivots(
      settings.equalLength,
      equalHigh,
      equalLow,
      equalLeg,
      "equal",
    );

    if (trailingRef.value) {
      if (candle.high >= trailingRef.value.top) {
        trailingRef.value.top = candle.high;
        trailingRef.value.topTime = candle.openTime;
      }
      if (candle.low <= trailingRef.value.bottom) {
        trailingRef.value.bottom = candle.low;
        trailingRef.value.bottomTime = candle.openTime;
      }
    }

    if (prevClose === null) continue;

    const bullishBar = settings.confluenceFilter
      ? candle.high - Math.max(candle.close, candle.open) >
        Math.min(candle.close, candle.open) - candle.low
      : true;
    const bearishBar = settings.confluenceFilter
      ? candle.high - Math.max(candle.close, candle.open) <
        Math.min(candle.close, candle.open) - candle.low
      : true;

    detectStructure(
      internalHigh,
      internalTrend,
      candle,
      prevClose,
      index,
      "internal",
      "bullish",
      internalHigh.currentLevel !== swingHigh.currentLevel && bullishBar,
      parsedHighs,
      parsedLows,
      times,
      internalOrderBlocks,
      structures,
      settings.maxOrderBlocks,
    );
    detectStructure(
      internalLow,
      internalTrend,
      candle,
      prevClose,
      index,
      "internal",
      "bearish",
      internalLow.currentLevel !== swingLow.currentLevel && bearishBar,
      parsedHighs,
      parsedLows,
      times,
      internalOrderBlocks,
      structures,
      settings.maxOrderBlocks,
    );
    detectStructure(
      swingHigh,
      swingTrend,
      candle,
      prevClose,
      index,
      "swing",
      "bullish",
      true,
      parsedHighs,
      parsedLows,
      times,
      swingOrderBlocks,
      structures,
      settings.maxOrderBlocks,
    );
    detectStructure(
      swingLow,
      swingTrend,
      candle,
      prevClose,
      index,
      "swing",
      "bearish",
      true,
      parsedHighs,
      parsedLows,
      times,
      swingOrderBlocks,
      structures,
      settings.maxOrderBlocks,
    );

    checkSignals(
      internalOrderBlocks,
      candle,
      index,
      "internal",
      settings.useCloseForSignal,
      signals,
      setups,
      trailingRef.value,
      swingTrend.bias,
    );
    checkSignals(
      swingOrderBlocks,
      candle,
      index,
      "swing",
      settings.useCloseForSignal,
      signals,
      setups,
      trailingRef.value,
      swingTrend.bias,
    );

    internalOrderBlocks = mitigateBlocks(
      internalOrderBlocks,
      candle,
      settings.obMitigation,
    );
    swingOrderBlocks = mitigateBlocks(
      swingOrderBlocks,
      candle,
      settings.obMitigation,
    );

    if (settings.detectFvg) {
      fairValueGaps = mitigateGaps(fairValueGaps, candle);
      const gap = detectFairValueGap(candles, index);
      if (gap) fairValueGaps.unshift(gap);
    }
  }

  const lastPrice = candles[candles.length - 1]!.close;
  const trailing = trailingRef.value;
  const zone = trailing ? classifyZone(lastPrice, trailing) : null;

  const toZone = (block: MutableOrderBlock, scope: StructureScope): OrderBlockZone => ({
    bias: block.bias,
    scope,
    high: block.high,
    low: block.low,
    barIndex: block.barIndex,
    time: block.time,
    signalled: block.signalled,
  });

  return {
    swingTrend: swingTrend.bias,
    internalTrend: internalTrend.bias,
    structures,
    orderBlocks: [
      ...internalOrderBlocks.map((block) => toZone(block, "internal")),
      ...swingOrderBlocks.map((block) => toZone(block, "swing")),
    ],
    signals,
    setups,
    equalLevels,
    fairValueGaps,
    trailing,
    zone,
  };
}

export function latestStructure(
  snapshot: LuxSmcSnapshot,
  scope?: StructureScope,
): StructureEvent | null {
  for (let index = snapshot.structures.length - 1; index >= 0; index--) {
    const event = snapshot.structures[index]!;
    if (!scope || event.scope === scope) return event;
  }
  return null;
}

export function latestSignal(snapshot: LuxSmcSnapshot): ObRetestSignal | null {
  return snapshot.signals.at(-1) ?? null;
}
