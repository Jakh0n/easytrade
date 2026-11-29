/**
 * Factors from the new data sources (Part A). Confidence points + stored values only, never hard
 * filters. Each source is computed in its own try block and needs its provider enabled; missing
 * data means the factor is simply absent (null values, no points).
 * Feature keys start with "df_" so the factor-stats table picks up the boolean ones.
 */
import type { EngineConfig } from "./config";
import { last, type Indicators } from "./indicators";
import { absorptionSupports, cvdChangeRatio, deltaDivergence, detectAbsorption, divergenceSupports } from "./orderflow";
import { providerEnabled } from "./providers/runtime";
import { round } from "./strategies/helpers";
import type { FactorValue, MarketData, Signal } from "./types";

export interface FactorResult {
  points: number;
  reasons: string[];
  factors: Record<string, FactorValue>;
}

function orderflowFactors(sig: Signal, data: MarketData, ind: Indicators, cfg: EngineConfig, out: FactorResult): void {
  const p = cfg.dataFactors.orderflow;
  const atr = last(ind.m15.atr);
  const candles = p.absTf === "5m" ? data.c5m : data.c15m;
  const abs = detectAbsorption(candles, atr, p);
  const div = deltaDivergence(data.c15m, p.divLookback);
  const trend = cvdChangeRatio(data.c15m, p.cvdTrendBars);
  if (abs === null && div === null && trend === null && !candles.some((c) => c.takerBuyVolume !== undefined)) return; // no taker data
  const absAligned = abs ? absorptionSupports(abs, sig.direction) : false;
  const divAligned = div ? divergenceSupports(div, sig.direction) : false;
  out.factors.df_absorption = abs?.side ?? null;
  out.factors.df_absorption_ratio = abs ? round(abs.ratio, 2) : null;
  out.factors.df_absorption_aligned = absAligned;
  out.factors.df_absorption_opposed = Boolean(abs) && !absAligned;
  out.factors.df_delta_div = div;
  out.factors.df_delta_div_aligned = divAligned;
  out.factors.df_delta_div_opposed = Boolean(div) && !divAligned;
  out.factors.df_cvd_trend_15m = trend === null ? null : round(trend, 3);
  if (abs) {
    out.points += absAligned ? p.absorptionAlignedPts : p.absorptionOpposedPts;
    const who = abs.side === "sell" ? "Sellers" : "Buyers";
    out.reasons.push(absAligned ? `${who} absorbed (${abs.ratio.toFixed(1)}x)` : `⚠ ${who.toLowerCase()} absorbed against trade`);
  }
  if (div) {
    out.points += divAligned ? p.divergenceAlignedPts : p.divergenceOpposedPts;
    out.reasons.push(divAligned ? `${div === "bullish" ? "Bullish" : "Bearish"} delta divergence` : `⚠ delta divergence against trade`);
  }
}

export function dataFactors(sig: Signal, data: MarketData, ind: Indicators, cfg: EngineConfig): FactorResult {
  const out: FactorResult = { points: 0, reasons: [], factors: {} };
  const sources: [string, boolean, () => void][] = [
    ["orderflow", providerEnabled(cfg, "orderflow"), () => orderflowFactors(sig, data, ind, cfg, out)],
  ];
  for (const [, enabled, run] of sources) {
    if (!enabled) continue;
    try {
      run();
    } catch {
      // A broken data factor must never block or crash a signal: skip it.
    }
  }
  return out;
}
