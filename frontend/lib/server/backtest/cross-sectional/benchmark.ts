import { computeEquityMetrics, type EquityMetrics, type EquityPoint } from "../equity-metrics";
import type { AlignedUniverse } from "./align";

/**
 * Buy-and-hold benchmarks.
 *
 * Without them a backtest is unfalsifiable. Crypto rose over most measurable
 * windows, so any long-biased strategy shows a profit; the only question worth
 * answering is whether the work was better than holding the assets and doing
 * nothing. These curves start on the same bar as the strategy and pay no costs,
 * which makes them a deliberately hard bar to clear.
 */

export interface Benchmark {
  label: string;
  metrics: EquityMetrics;
}

function curveFor(
  universe: AlignedUniverse,
  symbols: string[],
  startIndex: number,
  initialEquity: number,
): EquityPoint[] {
  const entries = symbols
    .map((symbol) => ({
      symbol,
      entryPrice: universe.closes.get(symbol)?.[startIndex] ?? NaN,
    }))
    .filter((entry) => Number.isFinite(entry.entryPrice) && entry.entryPrice > 0);

  if (entries.length === 0) {
    return [];
  }

  const perSymbol = initialEquity / entries.length;
  const curve: EquityPoint[] = [];

  for (let index = startIndex; index < universe.times.length; index++) {
    let equity = 0;

    for (const entry of entries) {
      const price = universe.closes.get(entry.symbol)?.[index] ?? NaN;
      equity += Number.isFinite(price)
        ? (perSymbol * price) / entry.entryPrice
        : perSymbol;
    }

    curve.push({ time: universe.times[index]!, equity });
  }

  return curve;
}

/**
 * Equal-weight hold of everything that already traded at the start bar, plus the
 * single-asset hold most people would compare against.
 */
export function buildBenchmarks(params: {
  universe: AlignedUniverse;
  startIndex: number;
  initialEquity: number;
  barMs: number;
  singleSymbol?: string;
}): Benchmark[] {
  const { universe, startIndex, initialEquity, barMs } = params;
  const single = params.singleSymbol ?? "BTCUSDT";

  const benchmarks: Array<{ label: string; symbols: string[] }> = [
    { label: "hold: teng ulush", symbols: universe.symbols },
  ];

  if (universe.symbols.includes(single)) {
    benchmarks.push({ label: `hold: ${single}`, symbols: [single] });
  }

  return benchmarks
    .map((benchmark) => ({
      label: benchmark.label,
      curve: curveFor(universe, benchmark.symbols, startIndex, initialEquity),
    }))
    .filter((benchmark) => benchmark.curve.length > 1)
    .map((benchmark) => ({
      label: benchmark.label,
      metrics: computeEquityMetrics(benchmark.curve, barMs),
    }));
}
