import { getKlines } from "./binance.service";
import {
  analyzeLuxSmc,
  latestStructure,
  type LuxSmcSnapshot,
  type ObRetestSignal,
  type OrderBlockZone,
  type SmcBias,
} from "./lux-smc";
import type {
  LuxSmcAnalysisResponse,
  MarketType,
  StrategyChecklistItem,
  TradeSide,
} from "../types/index";

const VERDICT_LABELS: Record<LuxSmcAnalysisResponse["verdict"], string> = {
  enter: "Kirish",
  wait: "Kutish",
  avoid: "Kirmaslik",
};

const ANALYSIS_INTERVAL = "1h";
const ANALYSIS_LIMIT = 500;
const SIGNAL_LOOKBACK_BARS = 5;
const MIN_RISK_REWARD = 2;
const ATR_STOP_BUFFER = 0.1;
const FALLBACK_RR = 2.5;

function closedCandles<T extends { closeTime: number }>(candles: T[]): T[] {
  const last = candles.at(-1);
  if (last && last.closeTime > Date.now()) {
    return candles.slice(0, -1);
  }
  return candles;
}

function biasToSide(bias: SmcBias | null, marketType: MarketType): TradeSide {
  if (bias === "bullish") return "long";
  if (bias === "bearish") return marketType === "futures" ? "short" : null;
  return null;
}

function signalMatchesSide(signal: ObRetestSignal, side: TradeSide): boolean {
  if (side === "long") return signal.type === "buy";
  if (side === "short") return signal.type === "sell";
  return false;
}

function pickEntryBlock(
  snapshot: LuxSmcSnapshot,
  side: TradeSide,
  recentSignal: ObRetestSignal | null,
): OrderBlockZone | null {
  const wantedBias: SmcBias | null =
    side === "long" ? "bullish" : side === "short" ? "bearish" : null;
  if (!wantedBias) return null;

  if (recentSignal) {
    const fromSignal = snapshot.orderBlocks.find(
      (block) =>
        block.scope === recentSignal.scope &&
        block.bias === wantedBias &&
        Math.abs(block.high - recentSignal.high) < 1e-8 &&
        Math.abs(block.low - recentSignal.low) < 1e-8,
    );
    if (fromSignal) return fromSignal;
  }

  return (
    snapshot.orderBlocks.find((block) => block.bias === wantedBias) ?? null
  );
}

function recentMatchingSignal(
  snapshot: LuxSmcSnapshot,
  side: TradeSide,
  lastIndex: number,
): ObRetestSignal | null {
  for (let index = snapshot.signals.length - 1; index >= 0; index--) {
    const signal = snapshot.signals[index]!;
    if (!signalMatchesSide(signal, side)) continue;
    if (lastIndex - signal.barIndex <= SIGNAL_LOOKBACK_BARS) return signal;
    break;
  }
  return null;
}

function zoneAligned(side: TradeSide, zone: LuxSmcSnapshot["zone"]): boolean {
  if (!zone || !side) return false;
  if (side === "long") return zone === "discount" || zone === "equilibrium";
  return zone === "premium" || zone === "equilibrium";
}

function computeLevels(
  snapshot: LuxSmcSnapshot,
  side: TradeSide,
  block: OrderBlockZone | null,
  price: number,
): { entryZone: [number, number] | null; stopLoss: number; takeProfit: number; riskReward: number } {
  if (!side || !block) {
    return { entryZone: null, stopLoss: 0, takeProfit: 0, riskReward: 0 };
  }

  const entryZone: [number, number] = [block.low, block.high];
  const entry = Math.min(Math.max(price, block.low), block.high);
  const range = Math.max(block.high - block.low, price * 0.001);
  const buffer = range * ATR_STOP_BUFFER;

  const stopLoss = side === "long" ? block.low - buffer : block.high + buffer;
  const risk = Math.abs(entry - stopLoss);

  const liquidity =
    side === "long" ? snapshot.trailing?.top : snapshot.trailing?.bottom;
  let takeProfit =
    side === "long" ? entry + risk * FALLBACK_RR : entry - risk * FALLBACK_RR;

  if (liquidity !== undefined) {
    const reward = side === "long" ? liquidity - entry : entry - liquidity;
    if (reward >= risk * MIN_RISK_REWARD) {
      takeProfit = liquidity;
    }
  }

  const reward = side === "long" ? takeProfit - entry : entry - takeProfit;
  const riskReward = risk > 0 ? reward / risk : 0;

  return { entryZone, stopLoss, takeProfit, riskReward };
}

function buildChecklist(params: {
  hasSwing: boolean;
  hasInternal: boolean;
  hasBlock: boolean;
  hasSignal: boolean;
  zoneOk: boolean;
  riskReward: number;
}): StrategyChecklistItem[] {
  return [
    {
      label: "Swing BOS / CHoCH",
      passed: params.hasSwing,
      detail: params.hasSwing
        ? "Swing struktura buzildi"
        : "Swing BOS yoki CHoCH hali yo'q",
    },
    {
      label: "Internal tasdiqlash",
      passed: params.hasInternal,
      detail: params.hasInternal
        ? "Ichki struktura ham tasdiqladi"
        : "Ichki BOS/CHoCH kutilmoqda",
    },
    {
      label: "Order Block",
      passed: params.hasBlock,
      detail: params.hasBlock
        ? "Mitigatsiya qilinmagan OB bor"
        : "Faol order block yo'q",
    },
    {
      label: "OB qayta test",
      passed: params.hasSignal,
      detail: params.hasSignal
        ? "Narx OB zonasiga qaytdi — signal"
        : "OB retest hali bo'lmadi",
    },
    {
      label: "Premium / Discount",
      passed: params.zoneOk,
      detail: params.zoneOk
        ? "Narx qiymat zonasida"
        : "Long uchun discount, short uchun premium kerak",
    },
    {
      label: "R:R ≥ 1:2",
      passed: params.riskReward >= MIN_RISK_REWARD,
      detail: `Hozirgi R:R = 1:${params.riskReward.toFixed(1)}`,
    },
  ];
}

function computeScore(checklist: StrategyChecklistItem[]): number {
  const weights = [20, 15, 20, 25, 10, 10];
  return checklist.reduce(
    (total, item, index) => total + (item.passed ? (weights[index] ?? 0) : 0),
    0,
  );
}

function determineVerdict(
  checklist: StrategyChecklistItem[],
  score: number,
): LuxSmcAnalysisResponse["verdict"] {
  const swingOk = checklist[0]!.passed;
  const blockOk = checklist[2]!.passed;
  const signalOk = checklist[3]!.passed;
  const zoneOk = checklist[4]!.passed;
  const rrOk = checklist[5]!.passed;

  if (swingOk && blockOk && signalOk && zoneOk && rrOk && score >= 75) {
    return "enter";
  }

  if (swingOk && blockOk && score >= 40) {
    return "wait";
  }

  return "avoid";
}

function buildReason(
  verdict: LuxSmcAnalysisResponse["verdict"],
  side: TradeSide,
  signal: ObRetestSignal | null,
  hasBlock: boolean,
  hasSwing: boolean,
): string {
  if (verdict === "enter" && signal) {
    return `${signal.type === "buy" ? "BUY" : "SELL"} — narx ${signal.scope} order block zonasiga qaytdi. Kirish OB ichida, chiqish SL/TP da.`;
  }

  if (verdict === "wait") {
    const missing: string[] = [];
    if (!hasSwing) missing.push("swing struktura");
    if (!hasBlock) missing.push("order block");
    if (!signal) missing.push("OB retest");
    return missing.length > 0
      ? `Setup shakllanmoqda — ${missing.join(", ")} kutilmoqda`
      : "Shartlar deyarli tayyor, retestni kuzating";
  }

  return side
    ? "Struktura yoki order block yetarli emas — kirmang"
    : "Swing trend yo'nalishi aniqlanmadi";
}

export function buildLuxSmcFromSnapshot(
  symbol: string,
  marketType: MarketType,
  candles: { close: number; closeTime: number; high: number; low: number }[],
  snapshot: LuxSmcSnapshot,
): LuxSmcAnalysisResponse {
  const last = candles.at(-1);
  const currentPrice = last?.close ?? 0;
  const lastIndex = Math.max(candles.length - 1, 0);

  const swing = latestStructure(snapshot, "swing");
  const internal = latestStructure(snapshot, "internal");
  const side = biasToSide(snapshot.swingTrend, marketType);
  const alignedSignal = recentMatchingSignal(snapshot, side, lastIndex);
  const block = pickEntryBlock(snapshot, side, alignedSignal);
  const levels = computeLevels(snapshot, side, block, currentPrice);
  const hasSignal = alignedSignal !== null;
  const zoneOk = zoneAligned(side, snapshot.zone);

  const checklist = buildChecklist({
    hasSwing: swing !== null,
    hasInternal: internal !== null,
    hasBlock: block !== null,
    hasSignal,
    zoneOk,
    riskReward: levels.riskReward,
  });

  const score = computeScore(checklist);
  const verdict = side ? determineVerdict(checklist, score) : "avoid";

  const equalHigh =
    [...snapshot.equalLevels].reverse().find((level) => level.kind === "eqh") ??
    null;
  const equalLow =
    [...snapshot.equalLevels].reverse().find((level) => level.kind === "eql") ??
    null;

  return {
    strategyId: "lux_smc",
    symbol: symbol.toUpperCase(),
    marketType,
    currentPrice,
    side,
    verdict,
    verdictLabel: VERDICT_LABELS[verdict],
    score,
    reason: buildReason(verdict, side, alignedSignal, block !== null, swing !== null),
    timeframe: ANALYSIS_INTERVAL,
    swingTrend: snapshot.swingTrend,
    internalTrend: snapshot.internalTrend,
    swingStructure: swing
      ? { type: swing.kind, bias: swing.bias, level: swing.level }
      : null,
    internalStructure: internal
      ? { type: internal.kind, bias: internal.bias, level: internal.level }
      : null,
    equalHighsLows: {
      eqh: equalHigh?.level ?? null,
      eql: equalLow?.level ?? null,
    },
    orderBlocks: snapshot.orderBlocks.slice(0, 8).map((item) => ({
      bias: item.bias,
      scope: item.scope,
      high: item.high,
      low: item.low,
      signalled: item.signalled,
    })),
    fairValueGaps: snapshot.fairValueGaps.slice(0, 6).map((gap) => ({
      bias: gap.bias,
      top: gap.top,
      bottom: gap.bottom,
    })),
    zone: snapshot.zone,
    signal: alignedSignal
      ? {
          type: alignedSignal.type,
          scope: alignedSignal.scope,
          zone: [alignedSignal.low, alignedSignal.high],
        }
      : null,
    entryType: block ? "ob" : null,
    entryZone: levels.entryZone,
    stopLoss: levels.stopLoss,
    takeProfit: levels.takeProfit,
    riskReward: levels.riskReward,
    checklist,
    generatedAt: new Date().toISOString(),
  };
}

export async function buildLuxSmcAnalysis(
  symbol: string,
  marketType: MarketType = "futures",
): Promise<LuxSmcAnalysisResponse> {
  const raw = await getKlines(symbol, ANALYSIS_INTERVAL, ANALYSIS_LIMIT, marketType);
  const candles = closedCandles(raw);

  if (candles.length < 60) {
    return buildLuxSmcFromSnapshot(
      symbol,
      marketType,
      candles,
      analyzeLuxSmc(candles, { swingSize: Math.min(20, Math.max(5, candles.length - 10)) }),
    );
  }

  const snapshot = analyzeLuxSmc(candles);
  return buildLuxSmcFromSnapshot(symbol, marketType, candles, snapshot);
}
