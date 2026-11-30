import { breadthFactors, computeBreadth } from "../signal-engine/breadth";
import { ENGINE_CONFIG } from "../signal-engine/config";
import type { MarketContext, MarketData, Signal } from "../signal-engine/types";
import type { Candle } from "../types/index";

const H1 = 3_600_000;
const M15 = 900_000;
const T0 = Date.UTC(2026, 5, 1);

function series(n: number, step: number, start: number, slope: number): Candle[] {
  return Array.from({ length: n }, (_, i) => {
    const p = start + slope * i;
    const openTime = T0 + i * step;
    return { openTime, closeTime: openTime + step - 1, open: p, high: p, low: p, close: p, volume: 1, takerBuyVolume: 0.5 };
  });
}

function coin(symbol: string, slope: number): MarketData {
  // 1H and 15m end at the same time.
  const c1h = series(200, H1, 100, slope);
  const c15m = series(800, M15, 100, slope / 4);
  return { symbol, c1h, c15m } as unknown as MarketData;
}

describe("computeBreadth", () => {
  it("scores a broadly rising market near +1 and a falling one near −1", () => {
    const up = Array.from({ length: 12 }, (_, i) => coin(`U${i}`, 0.1));
    const b = computeBreadth(up, ENGINE_CONFIG)!;
    expect(b.up4hPct).toBe(100);
    expect(b.aboveEmaPct).toBe(100);
    expect(b.score).toBeCloseTo(1, 6);
    const down = Array.from({ length: 12 }, (_, i) => coin(`D${i}`, -0.1));
    expect(computeBreadth(down, ENGINE_CONFIG)!.score).toBeCloseTo(-1, 6);
  });

  it("needs minCoins", () => {
    expect(computeBreadth([coin("A", 0.1)], ENGINE_CONFIG)).toBeNull();
  });

  it("aligns factors with the trade direction", () => {
    const ctx = { breadth: { score: 0.7, up4hPct: 90, aboveEmaPct: 80, med4hPct: 1.2 } } as unknown as MarketContext;
    const short = breadthFactors({ direction: "short" } as Signal, ctx, ENGINE_CONFIG);
    expect(short.mkt_align).toBeCloseTo(-0.7, 6);
    expect(short.mkt_against).toBe(true);
    expect(breadthFactors({ direction: "long" } as Signal, ctx, ENGINE_CONFIG).mkt_with).toBe(true);
    expect(breadthFactors({ direction: "long" } as Signal, undefined, ENGINE_CONFIG)).toEqual({});
  });
});
