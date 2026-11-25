import {
  evaluateCrossSectional,
  requiredHistoryBars,
} from "../../services/cross-sectional/index";
import type { FundingRate } from "../../types/index";
import { fundingPayment } from "../cost-model";
import {
  computeEquityMetrics,
  monthlyReturns,
  type EquityPoint,
} from "../equity-metrics";
import { intervalToMs } from "../history";
import type { CostConfig } from "../types";
import { alignUniverse, closesUpTo, type AlignedUniverse } from "./align";
import type {
  CrossSectionalReport,
  CrossSectionalSegment,
  LegAttribution,
  RebalanceRecord,
  RunCrossSectionalParams,
  SymbolAttribution,
} from "./types";

/**
 * Rebalancing portfolio simulator.
 *
 * The signal engine holds one position at a time and exits on a price level. This
 * one holds a whole book, marks it to market every bar, and only changes it on the
 * rebalance schedule. Nothing is closed intrabar, so there is no fill ambiguity to
 * model — the costs that decide this strategy are turnover and funding, and both
 * are charged in full.
 */

interface Attribution {
  grossPnl: number;
  funding: number;
  barsHeldLong: number;
  barsHeldShort: number;
}

function emptyAttribution(): Attribution {
  return { grossPnl: 0, funding: 0, barsHeldLong: 0, barsHeldShort: 0 };
}

/**
 * Funding settlements landing inside a bar, applied to the notional held over it.
 * The cursor advances monotonically, so each symbol's history is walked once
 * across the whole run instead of being filtered per bar.
 *
 * Only realised funding is charged — `fallbackFundingRate` is deliberately
 * ignored here. A matched book pays funding on the long leg and collects it on the
 * short, so a single assumed rate would cancel to exactly zero and hide the one
 * thing that matters: the *difference* in funding between leaders and laggards.
 */
function fundingForBar(params: {
  settlements: FundingRate[];
  cursor: { index: number };
  from: number;
  to: number;
  qty: number;
  price: number;
}): number {
  const { settlements, cursor, from, to, qty, price } = params;

  if (settlements.length === 0 || qty === 0) {
    return 0;
  }

  const notional = Math.abs(qty) * price;
  const side = qty > 0 ? "long" : "short";
  let charge = 0;

  while (cursor.index < settlements.length) {
    const settlement = settlements[cursor.index]!;

    if (settlement.fundingTime > to) {
      break;
    }

    if (settlement.fundingTime > from) {
      charge += fundingPayment(side, notional, settlement.rate);
    }

    cursor.index += 1;
  }

  return charge;
}

/**
 * Cost of trading `notional` worth of exposure. Fee and slippage are charged on
 * the traded notional, which is equivalent to filling at a slipped price but keeps
 * the rebalance arithmetic in one place.
 */
function transactionCost(notional: number, costs: CostConfig): number {
  return notional * (costs.takerFeeRate + costs.slippageBps / 10_000);
}

function priceAt(
  universe: AlignedUniverse,
  symbol: string,
  index: number,
): number {
  return universe.closes.get(symbol)?.[index] ?? NaN;
}

function buildSegments(
  curve: EquityPoint[],
  segments: number,
  barMs: number,
): CrossSectionalSegment[] {
  if (curve.length < 2 || segments < 1) {
    return [];
  }

  const start = curve[0]!.time;
  const end = curve[curve.length - 1]!.time;
  const sliceMs = (end - start) / segments;

  return Array.from({ length: segments }, (_unused, segment) => {
    const from = start + segment * sliceMs;
    const to = segment === segments - 1 ? end : from + sliceMs;
    const slice = curve.filter(
      (point) => point.time >= from && point.time <= to,
    );

    return {
      index: segment + 1,
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      metrics: computeEquityMetrics(slice, barMs),
    };
  });
}

export function runCrossSectional({
  candlesBySymbol,
  fundingBySymbol,
  config,
}: RunCrossSectionalParams): CrossSectionalReport {
  if (candlesBySymbol.size === 0) {
    throw new Error("Cross-sectional backtest uchun juftliklar bo'sh");
  }

  const universe = alignUniverse(candlesBySymbol);
  const barMs = intervalToMs(config.interval);
  const warmup = requiredHistoryBars(config.strategy);

  if (universe.times.length <= warmup + 1) {
    throw new Error(
      `Yetarli tarix yo'q: ${universe.times.length} bar, kamida ${warmup + 2} kerak`,
    );
  }

  /** Signed quantity per symbol: positive long, negative short. */
  const holdings = new Map<string, number>();
  const perSymbol = new Map<string, Attribution>();
  const fundingCursors = new Map<string, { index: number }>();
  const legs: Record<"long" | "short", { grossPnl: number; funding: number }> = {
    long: { grossPnl: 0, funding: 0 },
    short: { grossPnl: 0, funding: 0 },
  };

  for (const symbol of universe.symbols) {
    perSymbol.set(symbol, emptyAttribution());
    fundingCursors.set(symbol, { index: 0 });
  }

  const rebalanceLog: RebalanceRecord[] = [];
  const equityCurve: EquityPoint[] = [
    { time: universe.times[warmup]!, equity: config.initialEquity },
  ];

  let equity = config.initialEquity;
  let totalFees = 0;
  let totalFunding = 0;
  let totalTurnover = 0;
  let rebalances = 0;
  let rebalancesSkipped = 0;

  for (let index = warmup + 1; index < universe.times.length; index++) {
    const previousTime = universe.times[index - 1]!;
    const time = universe.times[index]!;

    for (const [symbol, qty] of holdings) {
      const previousPrice = priceAt(universe, symbol, index - 1);
      const price = priceAt(universe, symbol, index);

      if (!Number.isFinite(previousPrice) || !Number.isFinite(price)) {
        continue;
      }

      const barPnl = qty * (price - previousPrice);
      const charge = fundingForBar({
        settlements: fundingBySymbol.get(symbol) ?? [],
        cursor: fundingCursors.get(symbol)!,
        from: previousTime,
        to: time,
        qty,
        price: previousPrice,
      });

      const attribution = perSymbol.get(symbol)!;
      const leg = qty > 0 ? legs.long : legs.short;

      attribution.grossPnl += barPnl;
      attribution.funding += charge;
      leg.grossPnl += barPnl;
      leg.funding += charge;

      if (qty > 0) {
        attribution.barsHeldLong += 1;
      } else {
        attribution.barsHeldShort += 1;
      }

      equity += barPnl - charge;
      totalFunding += charge;
    }

    // The first bar of the loop is a rebalance, so the book is never idle while
    // waiting for the schedule to line up.
    const isRebalanceBar =
      (index - warmup - 1) % config.strategy.rebalanceEveryBars === 0;

    if (isRebalanceBar && equity > 0) {
      const targets = evaluateCrossSectional({
        time,
        closesBySymbol: closesUpTo(universe, index),
        config: config.strategy,
      });

      const targetQty = new Map<string, number>();

      for (const position of targets.positions) {
        const price = priceAt(universe, position.symbol, index);

        if (Number.isFinite(price) && price > 0) {
          targetQty.set(position.symbol, (position.weight * equity) / price);
        }
      }

      let turnover = 0;

      for (const symbol of universe.symbols) {
        const price = priceAt(universe, symbol, index);
        const current = holdings.get(symbol) ?? 0;
        const target = targetQty.get(symbol) ?? 0;

        if (!Number.isFinite(price) || price <= 0) {
          continue;
        }

        turnover += Math.abs(target - current) * price;

        if (target === 0) {
          holdings.delete(symbol);
        } else {
          holdings.set(symbol, target);
        }
      }

      const cost = transactionCost(turnover, config.costs);
      equity -= cost;
      totalFees += cost;
      totalTurnover += turnover;

      if (targets.skipReason) {
        rebalancesSkipped += 1;
      } else {
        rebalances += 1;
      }

      rebalanceLog.push({
        time,
        equity,
        longs: targets.positions
          .filter((position) => position.side === "long")
          .map((position) => position.symbol),
        shorts: targets.positions
          .filter((position) => position.side === "short")
          .map((position) => position.symbol),
        turnover,
        transactionCost: cost,
        skipReason: targets.skipReason,
      });
    }

    equityCurve.push({ time, equity });

    if (equity <= 0) {
      break;
    }
  }

  const bySymbol: SymbolAttribution[] = universe.symbols
    .map((symbol) => {
      const attribution = perSymbol.get(symbol)!;

      return {
        symbol,
        grossPnl: attribution.grossPnl,
        funding: attribution.funding,
        netPnl: attribution.grossPnl - attribution.funding,
        barsHeldLong: attribution.barsHeldLong,
        barsHeldShort: attribution.barsHeldShort,
      };
    })
    .sort((left, right) => right.netPnl - left.netPnl);

  const byLeg: LegAttribution[] = (["long", "short"] as const).map((leg) => ({
    leg,
    grossPnl: legs[leg].grossPnl,
    funding: legs[leg].funding,
    netPnl: legs[leg].grossPnl - legs[leg].funding,
  }));

  return {
    interval: config.interval,
    marketType: config.marketType,
    strategy: {
      id: "cross_sectional_momentum",
      label: `Cross-sectional momentum (${config.strategy.exposure})`,
    },
    config: config.strategy,
    from: new Date(universe.times[warmup]!).toISOString(),
    to: new Date(
      universe.times[universe.times.length - 1]!,
    ).toISOString(),
    symbols: universe.symbols,
    bars: equityCurve.length,
    rebalances,
    rebalancesSkipped,
    totalFees,
    totalFunding,
    totalTurnover,
    metrics: computeEquityMetrics(equityCurve, barMs),
    equityCurve,
    monthly: monthlyReturns(equityCurve),
    byLeg,
    bySymbol,
    bySegment: buildSegments(equityCurve, config.segments, barMs),
    rebalanceLog,
    generatedAt: new Date().toISOString(),
  };
}
