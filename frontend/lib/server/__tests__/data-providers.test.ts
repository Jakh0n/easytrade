import { ENGINE_CONFIG, type EngineConfig } from "../signal-engine/config";
import { dataFactors } from "../signal-engine/data-factors";
import { computeIndicators, resetIndicatorMemo } from "../signal-engine/indicators";
import { cvd, cvdChangeRatio, deltaDivergence, detectAbsorption } from "../signal-engine/orderflow";
import { factorStats, type TradeRow } from "../signal-engine/stats";
import { ProviderRun, RateLimitError, resetProviderRuntime, safeMessage } from "../signal-engine/providers/runtime";
import type { MarketData, Signal } from "../signal-engine/types";
import type { Candle } from "../types/index";

const M5 = 300_000;
const cfg: EngineConfig = ENGINE_CONFIG;
const p = cfg.dataFactors.orderflow;

function c(i: number, o: number, h: number, l: number, cl: number, vol: number, buy: number | undefined, step = M5): Candle {
  return { openTime: i * step, closeTime: i * step + step - 1, open: o, high: h, low: l, close: cl, volume: vol, takerBuyVolume: buy };
}

/** 48 balanced candles then a 3-candle window. */
function withWindow(win: Candle[]): Candle[] {
  const base = Array.from({ length: 48 }, (_, i) => c(i, 100, 100.3, 99.7, 100 + (i % 2 ? 0.1 : -0.1), 100, 50));
  return [...base, ...win.map((x, k) => ({ ...x, openTime: (48 + k) * M5, closeTime: (49 + k) * M5 - 1 }))];
}

describe("order flow (A2)", () => {
  it("computes CVD from taker buy volume and refuses candles without it", () => {
    expect(cvd([c(0, 1, 1, 1, 1, 100, 70), c(1, 1, 1, 1, 1, 100, 20)])).toEqual([40, -20]);
    expect(cvd([c(0, 1, 1, 1, 1, 100, undefined)])).toBeNull();
    expect(cvdChangeRatio([c(0, 1, 1, 1, 1, 100, 75), c(1, 1, 1, 1, 1, 100, 75)], 2)).toBeCloseTo(0.5);
  });

  it("detects buy absorption: heavy aggressive buying, price stuck → bearish", () => {
    const candles = withWindow([c(0, 100, 100.4, 99.9, 100.05, 400, 330), c(0, 100.05, 100.4, 99.9, 100.1, 400, 330), c(0, 100.1, 100.4, 99.9, 100.1, 400, 330)]);
    const a = detectAbsorption(candles, 1, p)!;
    expect(a.side).toBe("buy");
    expect(a.ratio).toBeGreaterThan(3);
  });

  it("no absorption when price follows the aggression", () => {
    const candles = withWindow([c(0, 100, 100.6, 100, 100.5, 400, 330), c(0, 100.5, 101, 100.4, 100.9, 400, 330), c(0, 100.9, 101.3, 100.8, 101.2, 400, 330)]);
    expect(detectAbsorption(candles, 1, p)).toBeNull();
  });

  it("detects bearish delta divergence: new high, CVD lower", () => {
    const base = Array.from({ length: 20 }, (_, i) => c(i, 100, 100 + i * 0.05 + 0.2, 99.8, 100 + i * 0.05, 100, i < 10 ? 80 : 50, 900_000));
    const top = c(20, 101, 102, 100.9, 101.8, 100, 20, 900_000);
    expect(deltaDivergence([...base, top], 20)).toBe("bearish");
  });
});

function md(c5m: Candle[]): MarketData {
  const c15m = Array.from({ length: 120 }, (_, i) => c(i, 100, 100.4, 99.6, 100, 100, 50, 900_000));
  return { symbol: "TESTUSDT", now: 0, price: 100, c4h: c15m, c1h: c15m, c15m, c5m, oi: [], funding: null, volume24hUsd: 1e8, btc1h: c15m };
}

const sig = (direction: "long" | "short"): Signal => ({
  symbol: "TESTUSDT", direction, strategy: "trend_pullback", kind: "entry", entryZoneLow: 99, entryZoneHigh: 100, stopLoss: 98, tp1: 102, tp2: 104,
  confidence: 60, triggerTime: 0, expiresAt: 1, invalidation: null, reasons: [], factors: {},
});

describe("data factors", () => {
  beforeEach(() => resetIndicatorMemo());
  const absorbed = withWindow([c(0, 100, 100.4, 99.9, 100.05, 400, 330), c(0, 100.05, 100.4, 99.9, 100.1, 400, 330), c(0, 100.1, 100.4, 99.9, 100.1, 400, 330)]);

  it("adds points when the factor supports the trade and subtracts when it opposes", () => {
    const d = md(absorbed);
    const ind = computeIndicators(d, cfg);
    const short = dataFactors(sig("short"), d, ind, cfg);
    const long = dataFactors(sig("long"), d, ind, cfg);
    expect(short.factors.df_absorption_aligned).toBe(true);
    expect(short.points).toBe(p.absorptionAlignedPts);
    expect(long.factors.df_absorption_opposed).toBe(true);
    expect(long.points).toBe(p.absorptionOpposedPts);
    expect(short.reasons[0]).toMatch(/Buyers absorbed/);
  });

  it("skips silently without taker data or with the provider disabled", () => {
    const noTaker = md(absorbed.map((x) => ({ ...x, takerBuyVolume: undefined })));
    noTaker.c15m = noTaker.c15m.map((x) => ({ ...x, takerBuyVolume: undefined }));
    const r = dataFactors(sig("short"), noTaker, computeIndicators(noTaker, cfg), cfg);
    expect(r).toEqual({ points: 0, reasons: [], factors: {} });
    const off = { ...cfg, providers: { ...cfg.providers, orderflow: { enabled: false } } };
    const d = md(absorbed);
    expect(dataFactors(sig("short"), d, computeIndicators(d, off), off).points).toBe(0);
  });
});

describe("provider runtime", () => {
  beforeEach(() => resetProviderRuntime());
  const fast = { ...cfg, providers: { ...cfg.providers, backoffMs: 1 } };

  it("caches, retries and serves stale data on failure (degraded, never throws)", async () => {
    const run = new ProviderRun(fast, 1_000);
    let n = 0;
    expect(await run.call("orderflow", "k", 10, async () => ++n)).toBe(1);
    expect(await run.call("orderflow", "k", 10, async () => ++n)).toBe(1); // cached
    const later = new ProviderRun(fast, 2_000);
    expect(await later.call("orderflow", "k", 10, async () => { throw new Error("boom https://x.io/a?apikey=SECRET"); })).toBe(1);
    const st = later.statuses()[0]!;
    expect(st.health).toBe("degraded");
    expect(st.lastError).not.toContain("SECRET");
  });

  it("goes down after consecutive failed runs and backs off on rate limits", async () => {
    let prev = new ProviderRun(fast, 0).statuses();
    for (let i = 0; i < cfg.providers.downAfterFailures; i++) {
      const run = new ProviderRun(fast, i * 60_000);
      run.report("orderflow", false, "no data");
      prev = run.statuses(prev);
    }
    expect(prev[0]!.health).toBe("down");

    const rl = new ProviderRun(fast, 10_000_000);
    let calls = 0;
    await rl.call("orderflow", "x", 1, async () => { calls++; throw new RateLimitError("HTTP 429", null); });
    await new ProviderRun(fast, 10_000_100).call("orderflow", "x", 1, async () => { calls++; return 1; });
    expect(calls).toBe(1); // second call skipped during cooldown
  });

  it("strips query strings from error text", () => {
    expect(safeMessage(new Error("GET https://api.x/v1?key=abc failed"))).toBe("GET https://api.x/v1?… failed");
  });
});

describe("factor stats", () => {
  it("compares signals with vs without a boolean data factor", () => {
    const row = (win: boolean, flag: boolean | undefined): TradeRow => ({
      strategies: ["trend_pullback"], primaryStrategy: "trend_pullback", regime: "TREND", grade: "C", kind: "entry", status: win ? "tp2" : "sl",
      resultR: win ? 2 : -1, netR: win ? 2 : -1, createdAt: 0, filledAt: 1, tp1At: null, closedAt: 2, features: flag === undefined ? {} : { df_x: flag },
    });
    const rows = [...Array(10).fill(0).map(() => row(true, true)), ...Array(10).fill(0).map(() => row(false, false)), row(true, undefined)];
    const [s] = factorStats(rows, ["df_"], 10);
    expect(s!.factor).toBe("df_x");
    expect(s!.with.signals).toBe(10);
    expect(s!.without.signals).toBe(10);
    expect(s!.edgeR).toBeCloseTo(3);
  });
});
