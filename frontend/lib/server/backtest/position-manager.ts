import type { Candle } from "../types/index";
import { costBufferPerUnit, fillPrice, tradeFee } from "./cost-model";
import type {
  BacktestSide,
  CostConfig,
  ExitReason,
  MarketRegime,
  ManagementConfig,
  TakeProfitLeg,
} from "./types";

/**
 * Position lifecycle simulation: scale-outs, breakeven, ATR trailing and time
 * stops.
 *
 * This is where most of a futures edge actually lives — a fixed "stop or 2R
 * target" model both understates good trades and overstates bad ones. Two rules
 * keep the simulation honest:
 *
 *  - Stops fill at the worse of the stop price and the bar open, so gaps and
 *    fast moves are not silently assumed to fill at the stop.
 *  - Scale-out legs are limit orders (maker fee, no slippage); stops and time
 *    exits are market orders (taker fee plus slippage).
 */

interface ManagedLeg extends TakeProfitLeg {
  filled: boolean;
}

export interface OpenPosition {
  side: BacktestSide;
  strategyId: string;
  label: string;
  regime: MarketRegime;
  openedIndex: number;
  entryTime: number;
  entryPrice: number;
  qty: number;
  remainingQty: number;
  initialStop: number;
  stop: number;
  riskPerUnit: number;
  riskAmount: number;
  legs: ManagedLeg[];
  realizedGrossPnl: number;
  fees: number;
  funding: number;
  exitNotional: number;
  exitQty: number;
  /** Best R reached using intrabar favourable excursion. */
  bestR: number;
  breakevenDone: boolean;
  trailActive: boolean;
  lastExitReason: ExitReason | null;
}

export interface OpenPositionParams {
  side: BacktestSide;
  strategyId: string;
  label: string;
  regime: MarketRegime;
  openedIndex: number;
  entryTime: number;
  /** Reference price before slippage; the fill is derived from it. */
  referencePrice: number;
  qty: number;
  stopLoss: number;
  takeProfits: TakeProfitLeg[];
  costs: CostConfig;
}

export interface ClosedPosition {
  exitPrice: number;
  exitTime: number;
  exitIndex: number;
  exitReason: ExitReason;
  grossPnl: number;
  fees: number;
  funding: number;
}

export interface BarInput {
  index: number;
  candle: Candle;
  atr: number;
  /** Funding charged for this bar, computed by the engine. */
  fundingCharge: number;
}

export interface ProcessBarConfig {
  management: ManagementConfig;
  costs: CostConfig;
  pessimisticIntrabar: boolean;
}

export function openPosition(params: OpenPositionParams): OpenPosition {
  const entryPrice = fillPrice(
    params.referencePrice,
    params.side,
    "open",
    params.costs.slippageBps,
  );
  const riskPerUnit = Math.abs(entryPrice - params.stopLoss);

  if (riskPerUnit <= 0) {
    throw new Error("Stop-loss kirish narxiga teng — risk nol bo'lishi mumkin emas");
  }

  return {
    side: params.side,
    strategyId: params.strategyId,
    label: params.label,
    regime: params.regime,
    openedIndex: params.openedIndex,
    entryTime: params.entryTime,
    entryPrice,
    qty: params.qty,
    remainingQty: params.qty,
    initialStop: params.stopLoss,
    stop: params.stopLoss,
    riskPerUnit,
    riskAmount: params.qty * riskPerUnit,
    legs: normalizeLegs(params.takeProfits, params.side, entryPrice),
    realizedGrossPnl: 0,
    fees: tradeFee(params.qty, entryPrice, params.costs.takerFeeRate),
    funding: 0,
    exitNotional: 0,
    exitQty: 0,
    bestR: 0,
    breakevenDone: false,
    trailActive: false,
    lastExitReason: null,
  };
}

/**
 * Drops targets on the wrong side of entry and orders the rest nearest-first, so
 * scale-outs always fill in the sequence price would actually reach them.
 */
function normalizeLegs(
  takeProfits: TakeProfitLeg[],
  side: BacktestSide,
  entryPrice: number,
): ManagedLeg[] {
  return takeProfits
    .filter((leg) =>
      side === "long" ? leg.price > entryPrice : leg.price < entryPrice,
    )
    .filter((leg) => leg.fraction > 0)
    .sort((left, right) =>
      side === "long" ? left.price - right.price : right.price - left.price,
    )
    .map((leg) => ({ ...leg, filled: false }));
}

function unrealizedR(position: OpenPosition, price: number): number {
  const move =
    position.side === "long"
      ? price - position.entryPrice
      : position.entryPrice - price;
  return move / position.riskPerUnit;
}

function grossPnlFor(
  position: OpenPosition,
  qty: number,
  exitPrice: number,
): number {
  const move =
    position.side === "long"
      ? exitPrice - position.entryPrice
      : position.entryPrice - exitPrice;
  return move * qty;
}

function recordExit(
  position: OpenPosition,
  qty: number,
  exitPrice: number,
  order: "limit" | "market",
  reason: ExitReason,
  costs: CostConfig,
): void {
  const feeRate = order === "limit" ? costs.makerFeeRate : costs.takerFeeRate;

  position.realizedGrossPnl += grossPnlFor(position, qty, exitPrice);
  position.fees += tradeFee(qty, exitPrice, feeRate);
  position.exitNotional += qty * exitPrice;
  position.exitQty += qty;
  position.remainingQty -= qty;
  position.lastExitReason = reason;
}

/** A stop fills at the worse of the stop price and the bar's open. */
function stopFillPrice(
  position: OpenPosition,
  candle: Candle,
  costs: CostConfig,
): number {
  const gapAdjusted =
    position.side === "long"
      ? Math.min(position.stop, candle.open)
      : Math.max(position.stop, candle.open);

  return fillPrice(gapAdjusted, position.side, "close", costs.slippageBps);
}

function finalize(
  position: OpenPosition,
  exitIndex: number,
  exitTime: number,
  reason: ExitReason,
): ClosedPosition {
  return {
    exitPrice: position.exitQty > 0 ? position.exitNotional / position.exitQty : position.entryPrice,
    exitTime,
    exitIndex,
    exitReason: reason,
    grossPnl: position.realizedGrossPnl,
    fees: position.fees,
    funding: position.funding,
  };
}

function isFlat(position: OpenPosition): boolean {
  // Floating-point leftovers from fractional scale-outs must not keep a
  // position technically open.
  return position.remainingQty <= position.qty * 1e-9;
}

function touchedStop(position: OpenPosition, candle: Candle): boolean {
  return position.side === "long"
    ? candle.low <= position.stop
    : candle.high >= position.stop;
}

function touchedLeg(
  position: OpenPosition,
  leg: ManagedLeg,
  candle: Candle,
): boolean {
  return position.side === "long"
    ? candle.high >= leg.price
    : candle.low <= leg.price;
}

function applyStopMoves(
  position: OpenPosition,
  candle: Candle,
  atr: number,
  config: ProcessBarConfig,
): void {
  const { management, costs } = config;
  const isLong = position.side === "long";

  if (
    management.breakevenAtR !== null &&
    !position.breakevenDone &&
    position.bestR >= management.breakevenAtR
  ) {
    const buffer = costBufferPerUnit(position.entryPrice, costs);
    const breakevenStop = isLong
      ? position.entryPrice + buffer
      : position.entryPrice - buffer;

    if (isLong ? breakevenStop > position.stop : breakevenStop < position.stop) {
      position.stop = breakevenStop;
      position.breakevenDone = true;
    }
  }

  if (
    management.trailAfterR !== null &&
    position.bestR >= management.trailAfterR
  ) {
    position.trailActive = true;
  }

  if (position.trailActive && Number.isFinite(atr) && atr > 0) {
    const trailStop = isLong
      ? candle.close - management.trailAtrMultiple * atr
      : candle.close + management.trailAtrMultiple * atr;

    // A trailing stop may only tighten, never give risk back.
    if (isLong ? trailStop > position.stop : trailStop < position.stop) {
      position.stop = trailStop;
    }
  }
}

/**
 * Advances a position by one bar. Returns the closed trade when the position is
 * fully out, otherwise null.
 */
export function processBar(
  position: OpenPosition,
  bar: BarInput,
  config: ProcessBarConfig,
): ClosedPosition | null {
  const { candle, index } = bar;
  position.funding += bar.fundingCharge;

  const stopHit = touchedStop(position, candle);
  const reachableLegs = position.legs.filter(
    (leg) => !leg.filled && touchedLeg(position, leg, candle),
  );

  // Ambiguous bar: both stop and target inside the same candle. Without
  // sub-bar data the order is unknowable, so assume the stop unless configured
  // otherwise.
  if (stopHit && (reachableLegs.length === 0 || config.pessimisticIntrabar)) {
    const reason: ExitReason = position.breakevenDone ? "breakeven" : position.trailActive ? "trail" : "stop";
    recordExit(
      position,
      position.remainingQty,
      stopFillPrice(position, candle, config.costs),
      "market",
      reason,
      config.costs,
    );
    return finalize(position, index, candle.closeTime, reason);
  }

  for (const leg of reachableLegs) {
    const qty = Math.min(position.remainingQty, position.qty * leg.fraction);

    if (qty <= 0) {
      continue;
    }

    leg.filled = true;
    recordExit(position, qty, leg.price, "limit", "target", config.costs);

    if (isFlat(position)) {
      return finalize(position, index, candle.closeTime, "target");
    }
  }

  if (stopHit) {
    const reason: ExitReason = position.trailActive ? "trail" : "stop";
    recordExit(
      position,
      position.remainingQty,
      stopFillPrice(position, candle, config.costs),
      "market",
      reason,
      config.costs,
    );
    return finalize(position, index, candle.closeTime, reason);
  }

  const favourablePrice = position.side === "long" ? candle.high : candle.low;
  position.bestR = Math.max(position.bestR, unrealizedR(position, favourablePrice));

  const barsHeld = index - position.openedIndex;
  const { management } = config;

  const hitTimeStop =
    management.maxHoldBars !== null && barsHeld >= management.maxHoldBars;
  const hitStaleStop =
    management.staleAfterBars !== null &&
    barsHeld >= management.staleAfterBars &&
    position.bestR < management.staleMinR;

  if (hitTimeStop || hitStaleStop) {
    const reason: ExitReason = hitTimeStop ? "time" : "stale";
    recordExit(
      position,
      position.remainingQty,
      fillPrice(candle.close, position.side, "close", config.costs.slippageBps),
      "market",
      reason,
      config.costs,
    );
    return finalize(position, index, candle.closeTime, reason);
  }

  // Stop moves are applied last so they only affect subsequent bars — moving
  // the stop using this bar's close and then testing it against the same bar
  // would be look-ahead bias.
  applyStopMoves(position, candle, bar.atr, config);

  return null;
}

/** Liquidates a still-open position at the last available close. */
export function closeAtEndOfData(
  position: OpenPosition,
  index: number,
  candle: Candle,
  costs: CostConfig,
): ClosedPosition {
  recordExit(
    position,
    position.remainingQty,
    fillPrice(candle.close, position.side, "close", costs.slippageBps),
    "market",
    "end_of_data",
    costs,
  );
  return finalize(position, index, candle.closeTime, "end_of_data");
}
