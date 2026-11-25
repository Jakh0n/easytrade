import type { FundingRate } from "../types/index";
import type { BacktestSide, CostConfig } from "./types";

/**
 * Execution costs for USDⓈ-M perpetuals.
 *
 * A 2R target looks profitable until you subtract two taker fees, slippage on
 * both sides and every funding settlement the position sat through. On intraday
 * timeframes those costs routinely eat a third of the edge, so they are modelled
 * explicitly rather than assumed away.
 */

export const DEFAULT_COSTS: CostConfig = {
  takerFeeRate: 0.0005,
  makerFeeRate: 0.0002,
  slippageBps: 2,
  fallbackFundingRate: 0.0001,
};

const FUNDING_INTERVAL_MS = 8 * 60 * 60 * 1000;

/**
 * Fill price after adverse slippage. Whichever direction the order has to cross
 * the book, the fill is assumed to land against the trade.
 */
export function fillPrice(
  price: number,
  side: BacktestSide,
  action: "open" | "close",
  slippageBps: number,
): number {
  const adjustment = price * (slippageBps / 10_000);
  const buying =
    (side === "long" && action === "open") ||
    (side === "short" && action === "close");

  return buying ? price + adjustment : price - adjustment;
}

/** Commission for one side of a trade. */
export function tradeFee(
  qty: number,
  price: number,
  feeRate: number,
): number {
  return Math.abs(qty) * price * feeRate;
}

/**
 * Funding paid (positive) or received (negative) at one settlement.
 * Longs pay shorts while the rate is positive, which is the normal state of a
 * bull market — the reason a crowded long is expensive to hold.
 */
export function fundingPayment(
  side: BacktestSide,
  notional: number,
  rate: number,
): number {
  return side === "long" ? notional * rate : -notional * rate;
}

/** Settlements with `from < fundingTime <= to`. */
export function fundingSettlementsBetween(
  settlements: FundingRate[],
  from: number,
  to: number,
): FundingRate[] {
  return settlements.filter(
    (item) => item.fundingTime > from && item.fundingTime <= to,
  );
}

/**
 * Total funding for a position held between two timestamps. Falls back to a
 * synthetic settlement schedule at `fallbackFundingRate` when no history is
 * available, so an unfunded backtest is still charged a realistic baseline.
 */
export function fundingForHoldingPeriod(params: {
  side: BacktestSide;
  notional: number;
  from: number;
  to: number;
  settlements: FundingRate[];
  costs: CostConfig;
}): number {
  const { side, notional, from, to, settlements, costs } = params;

  if (to <= from || notional <= 0) {
    return 0;
  }

  if (settlements.length > 0) {
    return fundingSettlementsBetween(settlements, from, to).reduce(
      (total, item) => total + fundingPayment(side, notional, item.rate),
      0,
    );
  }

  const crossings = Math.floor((to - from) / FUNDING_INTERVAL_MS);
  return crossings * fundingPayment(side, notional, costs.fallbackFundingRate);
}

/**
 * Price offset that covers a round trip's fees and slippage, expressed per unit.
 * Used when moving a stop to "breakeven" so the flat trade is genuinely flat
 * instead of a small guaranteed loss.
 */
export function costBufferPerUnit(
  entryPrice: number,
  costs: CostConfig,
): number {
  const feeCost = entryPrice * costs.takerFeeRate * 2;
  const slippageCost = entryPrice * (costs.slippageBps / 10_000) * 2;
  return feeCost + slippageCost;
}
