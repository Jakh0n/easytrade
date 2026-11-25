import { DEFAULT_COSTS } from "../backtest/cost-model";
import { loadUniverseHistory } from "../backtest/cross-sectional/load";
import {
  defaultVariants,
  runSweep,
  type SweepResult,
} from "../backtest/cross-sectional/sweep";
import { num, renderTable } from "../backtest/format-table";
import { daysAgo } from "../backtest/history";
import { RESEARCH_UNIVERSE } from "../backtest/portfolio";
import {
  requiredHistoryBars,
  resolveCrossSectionalConfig,
} from "../services/cross-sectional/index";
import type { MarketType } from "../types/index";

/**
 * Robustness sweep over the cross-sectional configuration space.
 *
 *   npm run backtest:xs:sweep -- --interval 1d --days 1095
 */

interface SweepOptions {
  interval: string;
  days: number;
  marketType: MarketType;
  capital: number;
  withFunding: boolean;
}

function parseArgs(argv: string[]): SweepOptions {
  const flags = new Map<string, string>();

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;

    if (!token.startsWith("--")) {
      continue;
    }

    const next = argv[index + 1];

    if (next === undefined || next.startsWith("--")) {
      flags.set(token.slice(2), "true");
      continue;
    }

    flags.set(token.slice(2), next);
    index += 1;
  }

  return {
    interval: flags.get("interval") ?? "1d",
    days: Number(flags.get("days") ?? 1095),
    marketType: (flags.get("market") ?? "futures") as MarketType,
    capital: Number(flags.get("capital") ?? 10_000),
    withFunding: flags.get("funding") !== "false",
  };
}

function formatSweep(result: SweepResult): string {
  const rows = result.rows.map((row) => [
    row.label,
    `${num(row.returnPercent, 1)}%`,
    `${num(row.cagrPercent, 1)}%`,
    num(row.sharpe, 2),
    `${num(row.maxDrawdownPercent, 1)}%`,
    num(row.calmar, 2),
    String(row.rebalances),
    `$${num(row.costDrag, 0)}`,
  ]);

  const benchmarkRows = result.benchmarks.map((benchmark) => [
    benchmark.label,
    `${num(benchmark.metrics.returnPercent, 1)}%`,
    `${num(benchmark.metrics.cagrPercent, 1)}%`,
    num(benchmark.metrics.sharpe, 2),
    `${num(benchmark.metrics.maxDrawdownPercent, 1)}%`,
    num(benchmark.metrics.calmar, 2),
    "—",
    "$0",
  ]);

  const sharpes = result.rows.map((row) => row.sharpe).filter(Number.isFinite);
  const positive = sharpes.filter((value) => value > 0).length;
  const bestBenchmarkSharpe = Math.max(
    ...result.benchmarks.map((benchmark) => benchmark.metrics.sharpe),
    -Infinity,
  );
  const beatingBenchmark = sharpes.filter(
    (value) => value > bestBenchmarkSharpe,
  ).length;

  return [
    `SUPURGI · ${result.symbols} juftlik · ${result.from.slice(0, 10)} → ${result.to.slice(0, 10)}`,
    "",
    renderTable(
      [
        "Variant",
        "Daromad",
        "CAGR",
        "Sharpe",
        "Max DD",
        "Calmar",
        "Rebalans",
        "Xarajat",
      ],
      [...rows, ...benchmarkRows],
    ),
    "",
    `Musbat Sharpe: ${positive}/${sharpes.length} variant`,
    `Sharpe oralig'i: ${num(Math.min(...sharpes), 2)} … ${num(Math.max(...sharpes), 2)}`,
    `Eng yaxshi benchmark Sharpe: ${num(bestBenchmarkSharpe, 2)} — undan yuqori: ${beatingBenchmark}/${sharpes.length} variant`,
  ].join("\n");
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const strategy = resolveCrossSectionalConfig();
  const to = Date.now();
  const from = daysAgo(options.days, to);

  process.stdout.write(
    `${RESEARCH_UNIVERSE.length} juftlik · ${options.interval} · ${options.days} kun yuklanmoqda\n`,
  );

  const history = await loadUniverseHistory({
    symbols: RESEARCH_UNIVERSE,
    interval: options.interval,
    marketType: options.marketType,
    from,
    to,
    withFunding: options.withFunding,
    // The widest variant in the grid needs the longest warmup.
    minBars: requiredHistoryBars({ ...strategy, lookbackBars: 90 }) + 120,
    onSymbol: (symbol, position, total) => {
      process.stdout.write(`\r  [${position}/${total}] ${symbol}          `);
    },
  });

  process.stdout.write(`\r${" ".repeat(40)}\r`);

  if (history.skipped.length > 0) {
    process.stdout.write(
      `O'tkazib yuborildi: ${history.skipped
        .map((item) => `${item.symbol} (${item.reason})`)
        .join(", ")}\n`,
    );
  }

  const result = runSweep({
    history,
    base: {
      interval: options.interval,
      marketType: options.marketType,
      initialEquity: options.capital,
      costs: DEFAULT_COSTS,
      strategy,
      segments: 4,
    },
    variants: defaultVariants(),
  });

  process.stdout.write(`\n${formatSweep(result)}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Supurgi xatosi: ${message}\n`);
  process.exit(1);
});
