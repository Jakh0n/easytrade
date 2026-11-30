/**
 * Market breadth — a backtestable proxy for USDT dominance (USDT.D falls when coins rise broadly).
 * Built once per cycle from every symbol's closed candles (live and backtest identical):
 *
 *   up1h / up4h   % of coins whose return over 1h / 4h is positive
 *   med1h/4h/24h  median return (%) across coins
 *   aboveEma      % of coins whose last 1H close is above EMA(emaPeriod) on 1H
 *   score         −1 … +1: mean of (up4h − 50)/50 and (aboveEma − 50)/50  (+1 = everything rising)
 *
 * Per signal: `mkt_align` = score × direction (+ = the market is moving with the trade).
 */
import type { Candle } from "../types/index";
import type { EngineConfig } from "./config";
import { returnAt } from "./context";
import { round, sign } from "./strategies/helpers";
import type { FactorValue, MarketContext, MarketData, Signal } from "./types";

export interface Breadth {
  coins: number;
  up1hPct: number;
  up4hPct: number;
  med1hPct: number;
  med4hPct: number;
  med24hPct: number;
  aboveEmaPct: number;
  score: number;
}

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** EMA of the last `period × 3` closes (enough to converge), last value only. */
function lastEma(candles: Candle[], period: number): number {
  const n = candles.length;
  if (n < period) return NaN;
  const from = Math.max(0, n - period * 3);
  const k = 2 / (period + 1);
  let ema = candles[from]!.close;
  for (let i = from + 1; i < n; i++) ema = candles[i]!.close * k + ema * (1 - k);
  return ema;
}

export function computeBreadth(data: MarketData[], cfg: EngineConfig): Breadth | null {
  const p = cfg.market;
  const r1: number[] = [];
  const r4: number[] = [];
  const r24: number[] = [];
  let above = 0;
  let aboveN = 0;
  for (const d of data) {
    const t = d.c15m.at(-1)?.closeTime;
    if (!t) continue;
    const a = returnAt(d.c15m, t, 1);
    const b = returnAt(d.c15m, t, 4);
    const c = returnAt(d.c1h, t, 24);
    if (Number.isFinite(a)) r1.push(a);
    if (Number.isFinite(b)) r4.push(b);
    if (Number.isFinite(c)) r24.push(c);
    const ema = lastEma(d.c1h, p.emaPeriod);
    const close = d.c1h.at(-1)?.close;
    if (Number.isFinite(ema) && close !== undefined) {
      aboveN += 1;
      if (close > ema) above += 1;
    }
  }
  if (r4.length < p.minCoins || aboveN < p.minCoins) return null;
  const up = (xs: number[]) => (100 * xs.filter((x) => x > 0).length) / xs.length;
  const up4hPct = up(r4);
  const aboveEmaPct = (100 * above) / aboveN;
  return {
    coins: r4.length,
    up1hPct: r1.length ? up(r1) : NaN,
    up4hPct,
    med1hPct: median(r1),
    med4hPct: median(r4),
    med24hPct: median(r24),
    aboveEmaPct,
    score: ((up4hPct - 50) / 50 + (aboveEmaPct - 50) / 50) / 2,
  };
}

/** Factors for one signal. `mkt_with` / `mkt_against` are the booleans the with/without table uses. */
export function breadthFactors(sig: Signal, ctx: MarketContext | undefined, cfg: EngineConfig): Record<string, FactorValue> {
  const b = ctx?.breadth;
  if (!b) return {};
  const align = sign(sig.direction) * b.score;
  const t = cfg.market.alignThreshold;
  return {
    mkt_score: round(b.score, 3),
    mkt_up4h_pct: round(b.up4hPct, 1),
    mkt_above_ema_pct: round(b.aboveEmaPct, 1),
    mkt_med4h_pct: round(b.med4hPct, 3),
    mkt_align: round(align, 3),
    mkt_with: align >= t,
    mkt_against: align <= -t,
  };
}
