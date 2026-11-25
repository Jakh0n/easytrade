/** @jest-environment node */
import { aggregateCandles } from "../services/resample.service";
import type { Candle } from "../types/index";

const HOUR_MS = 3_600_000;
const FOUR_HOURS_MS = 4 * HOUR_MS;

/** Hourly candles starting exactly on a 4h boundary. */
function hourlyCandles(count: number): Candle[] {
  const start = Date.UTC(2024, 0, 1);

  return Array.from({ length: count }, (_unused, index) => {
    const openTime = start + index * HOUR_MS;
    const base = 100 + index;

    return {
      openTime,
      closeTime: openTime + HOUR_MS - 1,
      open: base,
      high: base + 2,
      low: base - 1,
      close: base + 1,
      volume: 10,
    };
  });
}

describe("aggregateCandles", () => {
  it("rejects a non-positive bucket size", () => {
    expect(() => aggregateCandles(hourlyCandles(4), 0)).toThrow(/musbat/);
  });

  it("merges base bars into higher-timeframe bars", () => {
    const base = hourlyCandles(8);
    const { candles } = aggregateCandles(base, FOUR_HOURS_MS);

    expect(candles).toHaveLength(2);

    const first = candles[0]!;
    expect(first.open).toBe(base[0]!.open);
    expect(first.close).toBe(base[3]!.close);
    expect(first.high).toBe(Math.max(...base.slice(0, 4).map((c) => c.high)));
    expect(first.low).toBe(Math.min(...base.slice(0, 4).map((c) => c.low)));
    expect(first.closeTime).toBe(base[3]!.closeTime);
    expect(first.volume).toBe(40);
  });

  it("only marks a higher-timeframe bar closed on the bar that completes it", () => {
    const { closedIndexForBase } = aggregateCandles(
      hourlyCandles(8),
      FOUR_HOURS_MS,
    );

    // First three hours of a 4h candle can only see bars before it: none exist.
    expect(closedIndexForBase.slice(0, 3)).toEqual([-1, -1, -1]);
    // The fourth hour completes aggregate bar 0.
    expect(closedIndexForBase[3]).toBe(0);
    // Hours inside the second aggregate bar still only see the first.
    expect(closedIndexForBase.slice(4, 7)).toEqual([0, 0, 0]);
    expect(closedIndexForBase[7]).toBe(1);
  });

  it("never exposes a higher-timeframe bar that has not finished", () => {
    const base = hourlyCandles(37);
    const { candles, closedIndexForBase } = aggregateCandles(
      base,
      FOUR_HOURS_MS,
    );

    base.forEach((candle, index) => {
      const closedIndex = closedIndexForBase[index]!;

      if (closedIndex < 0) {
        return;
      }

      // The visible aggregate must already have closed at or before this bar.
      expect(candles[closedIndex]!.closeTime).toBeLessThanOrEqual(
        candle.closeTime,
      );
    });
  });

  it("handles a trailing partial higher-timeframe bar", () => {
    const { candles, closedIndexForBase } = aggregateCandles(
      hourlyCandles(6),
      FOUR_HOURS_MS,
    );

    expect(candles).toHaveLength(2);
    // The last aggregate is incomplete in reality, but the final base bar is the
    // newest information available, so it counts as closed at that point.
    expect(closedIndexForBase[5]).toBe(1);
    expect(closedIndexForBase[4]).toBe(0);
  });
});
