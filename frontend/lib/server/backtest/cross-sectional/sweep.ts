import { requiredHistoryBars } from "../../services/cross-sectional/index";
import type { CrossSectionalConfig } from "../../services/cross-sectional/types";
import { intervalToMs } from "../history";
import { alignUniverse } from "./align";
import { buildBenchmarks, type Benchmark } from "./benchmark";
import { runCrossSectional } from "./engine";
import type {
  CrossSectionalBacktestConfig,
  RunCrossSectionalParams,
} from "./types";

/**
 * Parameter sweep.
 *
 * A single profitable configuration proves nothing: with enough knobs, one
 * setting always looks good. What separates an edge from a fit is whether the
 * result survives when the knobs move. The sweep reuses one loaded history for
 * every variant, so the comparison is exact and cheap.
 */

export interface SweepVariant {
  label: string;
  strategy: Partial<CrossSectionalConfig>;
}

export interface SweepRow {
  label: string;
  config: CrossSectionalConfig;
  returnPercent: number;
  cagrPercent: number;
  sharpe: number;
  maxDrawdownPercent: number;
  calmar: number;
  rebalances: number;
  costDrag: number;
}

export interface SweepResult {
  from: string;
  to: string;
  symbols: number;
  rows: SweepRow[];
  benchmarks: Benchmark[];
}

export function runSweep(params: {
  history: Pick<RunCrossSectionalParams, "candlesBySymbol" | "fundingBySymbol">;
  base: CrossSectionalBacktestConfig;
  variants: SweepVariant[];
}): SweepResult {
  const rows: SweepRow[] = [];
  let from = "";
  let to = "";
  let symbols = 0;

  for (const variant of params.variants) {
    const report = runCrossSectional({
      ...params.history,
      config: {
        ...params.base,
        strategy: { ...params.base.strategy, ...variant.strategy },
      },
    });

    from = report.from;
    to = report.to;
    symbols = report.symbols.length;

    rows.push({
      label: variant.label,
      config: report.config,
      returnPercent: report.metrics.returnPercent,
      cagrPercent: report.metrics.cagrPercent,
      sharpe: report.metrics.sharpe,
      maxDrawdownPercent: report.metrics.maxDrawdownPercent,
      calmar: report.metrics.calmar,
      rebalances: report.rebalances,
      costDrag: report.totalFees + report.totalFunding,
    });
  }

  const universe = alignUniverse(params.history.candlesBySymbol);

  return {
    from,
    to,
    symbols,
    rows,
    benchmarks: buildBenchmarks({
      universe,
      startIndex: requiredHistoryBars(params.base.strategy),
      initialEquity: params.base.initialEquity,
      barMs: intervalToMs(params.base.interval),
    }),
  };
}

/**
 * Grid that answers the two questions that matter: is the result stable when the
 * lookback, rebalance cadence and book width change, and would a plain long book
 * have done the same thing anyway?
 */
export function defaultVariants(): SweepVariant[] {
  const lookbacks = [14, 30, 45, 60, 90];
  const rebalances = [3, 7, 14, 30];
  const legs = [2, 3, 4, 6];

  return [
    ...lookbacks.map((lookbackBars) => ({
      label: `lookback ${lookbackBars}`,
      strategy: { lookbackBars },
    })),
    ...rebalances.map((rebalanceEveryBars) => ({
      label: `rebalans ${rebalanceEveryBars}`,
      strategy: { rebalanceEveryBars },
    })),
    ...legs.map((positionsPerLeg) => ({
      label: `leg kengligi ${positionsPerLeg}`,
      strategy: { positionsPerLeg },
    })),
    { label: "teng hajmlash", strategy: { weighting: "equal" } },
    { label: "risk tuzatishsiz", strategy: { riskAdjusted: false } },
    { label: "skip 0 bar", strategy: { skipRecentBars: 0 } },
    { label: "skip 5 bar", strategy: { skipRecentBars: 5 } },
    { label: "faqat long", strategy: { exposure: "long_only" } },
    { label: "faqat short", strategy: { exposure: "short_only" } },
  ];
}
