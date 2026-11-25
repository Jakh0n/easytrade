import type { Candle } from "../../types/index";

/**
 * Common time grid for a multi-symbol backtest.
 *
 * Symbols in the universe were listed years apart, so their candle arrays are
 * different lengths covering different spans. Indexing them positionally would
 * silently compare SUI's first month against BTC's third year. Every symbol is
 * therefore projected onto one shared timeline, and a symbol simply has no data
 * before its listing — which is exactly how the portfolio should see it.
 */

export interface AlignedUniverse {
  /** Ascending, de-duplicated bar open times across all symbols. */
  times: number[];
  symbols: string[];
  /** Per symbol, one entry per `times` index; `null` where the symbol has no bar. */
  candles: Map<string, Array<Candle | null>>;
  /** Per symbol, closes aligned to `times`, forward-filled after listing. */
  closes: Map<string, number[]>;
}

function buildTimeGrid(bySymbol: Map<string, Candle[]>): number[] {
  const times = new Set<number>();

  for (const candles of bySymbol.values()) {
    for (const candle of candles) {
      times.add(candle.openTime);
    }
  }

  return Array.from(times).sort((left, right) => left - right);
}

/**
 * Closes are forward-filled across missing bars so a one-off exchange gap does
 * not read as a price move. Bars before a symbol's first candle stay NaN, which
 * is what keeps a symbol out of the ranking until it genuinely has history.
 */
function alignSymbol(
  candles: Candle[],
  times: number[],
): { slots: Array<Candle | null>; closes: number[] } {
  const byOpenTime = new Map(candles.map((candle) => [candle.openTime, candle]));
  const slots: Array<Candle | null> = [];
  const closes: number[] = [];

  let lastClose = NaN;

  for (const time of times) {
    const candle = byOpenTime.get(time) ?? null;

    if (candle) {
      lastClose = candle.close;
    }

    slots.push(candle);
    closes.push(lastClose);
  }

  return { slots, closes };
}

export function alignUniverse(bySymbol: Map<string, Candle[]>): AlignedUniverse {
  const times = buildTimeGrid(bySymbol);
  const candles = new Map<string, Array<Candle | null>>();
  const closes = new Map<string, number[]>();

  for (const [symbol, symbolCandles] of bySymbol) {
    const aligned = alignSymbol(symbolCandles, times);
    candles.set(symbol, aligned.slots);
    closes.set(symbol, aligned.closes);
  }

  return {
    times,
    symbols: Array.from(bySymbol.keys()),
    candles,
    closes,
  };
}

/**
 * Closes for every symbol up to and including `index`, restricted to symbols
 * that have a real price at `index`. Trailing NaNs never appear, so the scorer
 * cannot be handed a window that starts before a symbol was listed.
 */
export function closesUpTo(
  universe: AlignedUniverse,
  index: number,
): Map<string, number[]> {
  const window = new Map<string, number[]>();

  for (const symbol of universe.symbols) {
    const series = universe.closes.get(symbol)!;
    const current = series[index];

    if (current === undefined || !Number.isFinite(current)) {
      continue;
    }

    const history = series.slice(0, index + 1);
    const firstValid = history.findIndex((value) => Number.isFinite(value));

    window.set(symbol, history.slice(firstValid));
  }

  return window;
}
