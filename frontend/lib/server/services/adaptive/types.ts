import type {
  Candle,
  MarketRegime,
  MarketType,
  StrategyChecklistItem,
} from "../../types/index";
import type { RegimeSeries } from "../regime.service";

export type AdaptivePlaybook =
  | "trend_pullback"
  | "range_fade"
  | "squeeze_breakout";

export type AdaptiveSide = "long" | "short";

export interface AdaptiveTarget {
  price: number;
  /** Share of the position closed at this target. */
  fraction: number;
  label: string;
}

export interface AdaptiveSignal {
  side: AdaptiveSide;
  playbook: AdaptivePlaybook;
  playbookLabel: string;
  regime: MarketRegime;
  entryPrice: number;
  stopLoss: number;
  targets: AdaptiveTarget[];
  /** Blended R if every target fills, weighted by its share. */
  riskReward: number;
  score: number;
  reason: string;
  checklist: StrategyChecklistItem[];
}

/** Indicator series aligned index-for-index with the entry-timeframe candles. */
export interface AdaptiveSeries {
  ema20: number[];
  ema50: number[];
  ema200: number[];
  rsi: number[];
  atr: number[];
  regime: RegimeSeries;
}

/** Higher-timeframe state read from the newest *closed* higher-timeframe bar. */
export interface HtfSnapshot {
  regime: MarketRegime;
  adx: number;
  price: number;
  ema200: number;
  directionUp: boolean;
}

export interface AdaptiveConfig {
  /**
   * Playbooks allowed to fire. Kept configurable so a playbook that measures
   * negative can be switched off from evidence instead of deleted from the code.
   */
  enabledPlaybooks: AdaptivePlaybook[];
  /** Minimum blended reward:risk required to take a setup. */
  minRiskReward: number;
  /** ATR fraction added beyond structure when placing the stop. */
  stopAtrBuffer: number;
  /** Stop must sit at least this many ATR away, so noise cannot trigger it. */
  minStopAtrMultiple: number;
  /** Reject setups needing a stop wider than this share of price. */
  maxStopPercent: number;
  /** Skip markets too quiet for costs to be worth paying. */
  minAtrPercent: number;
  swingLookback: number;
  rangeLookback: number;
  /** Bars before the current one that may contain the pullback touch. */
  pullbackBars: number;
  /**
   * How far above the pullback zone price must have travelled first, in ATR.
   * Without this there is no impulse leg to pull back from, and the rule degrades
   * into "any bar near the moving averages".
   */
  impulseAtrMultiple: number;
  /** Reject a trend entry stretched this many ATR beyond EMA50. */
  maxExtensionAtr: number;
  trendRsiMin: number;
  trendRsiMax: number;
  rangeRsiLong: number;
  rangeRsiShort: number;
  /** Share of the range edge that still counts as "at the edge". */
  rangeEdgeFraction: number;
  /** Expansion bar must span at least this many ATR to confirm a breakout. */
  squeezeExpansionAtr: number;
  /** Block new longs above +rate and new shorts below −rate (per 8h fraction). */
  fundingVetoRate: number;
  /** Share taken off at the first target. */
  firstTargetFraction: number;
}

export interface AdaptiveInput {
  candles: Candle[];
  /** Absolute index of the bar being evaluated. */
  index: number;
  series: AdaptiveSeries;
  htf: HtfSnapshot | null;
  /** Current funding rate as an 8h fraction, or null when unknown. */
  fundingRate: number | null;
  marketType: MarketType;
  config: AdaptiveConfig;
}

/** Scalars resolved once by the orchestrator and shared with every playbook. */
export interface PlaybookContext {
  candles: Candle[];
  index: number;
  candle: Candle;
  price: number;
  atr: number;
  ema20: number;
  ema50: number;
  rsi: number;
  htf: HtfSnapshot;
  config: AdaptiveConfig;
  marketType: MarketType;
}

export interface PlaybookResult {
  side: AdaptiveSide;
  playbook: AdaptivePlaybook;
  playbookLabel: string;
  stopLoss: number;
  targets: AdaptiveTarget[];
  checklist: StrategyChecklistItem[];
  reason: string;
}
