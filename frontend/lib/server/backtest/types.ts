import type { Candle, MarketRegime, MarketType } from "../types/index";

export type { MarketRegime };

export type BacktestSide = "long" | "short";

export type ExitReason =
  | "stop"
  | "target"
  | "trail"
  | "breakeven"
  | "time"
  | "stale"
  | "end_of_data";

/** A scale-out target: close `fraction` of the original quantity at `price`. */
export interface TakeProfitLeg {
  price: number;
  fraction: number;
}

/** What a strategy hands to the engine when it wants to open a trade. */
export interface StrategySignal {
  side: BacktestSide;
  stopLoss: number;
  takeProfits: TakeProfitLeg[];
  /** Bucket key used in the report, e.g. the detected strategy type. */
  strategyId: string;
  label: string;
  /**
   * Regime the strategy actually based its decision on. Multi-timeframe
   * strategies read the higher timeframe, so without this the report would
   * bucket trades by the entry timeframe's regime and misrepresent which market
   * state each trade was taken in.
   */
  regime?: MarketRegime;
}

export interface BarContext {
  /** Index of the current bar in the full candle history. */
  index: number;
  candle: Candle;
  /** Candle history ending at `index`, bounded by `BacktestConfig.lookbackWindow`. */
  window: Candle[];
  /** Index in the full history that `window[0]` corresponds to. */
  windowStart: number;
  /** Index of `candle` inside `window`. */
  windowIndex: number;
  atr: number;
  regime: MarketRegime;
}

/**
 * Strategies plug into the engine through this interface. Adapters are built by
 * a factory that receives the full candle history once, so indicator series can
 * be precomputed instead of recalculated on every bar.
 */
export interface StrategyAdapter {
  readonly id: string;
  readonly label: string;
  readonly warmupBars: number;
  evaluate(context: BarContext): StrategySignal | null;
}

export type StrategyAdapterFactory = (
  candles: Candle[],
  marketType: MarketType,
) => StrategyAdapter;

export interface CostConfig {
  /** Fraction of notional charged per side when crossing the spread. */
  takerFeeRate: number;
  makerFeeRate: number;
  /** Adverse fill assumption, in basis points of price, per side. */
  slippageBps: number;
  /** Per-8h funding fraction assumed when no funding history is supplied. */
  fallbackFundingRate: number;
}

export interface ManagementConfig {
  /** Move the stop to entry + cost buffer once the trade reaches this R. */
  breakevenAtR: number | null;
  /** Begin ATR trailing once the trade reaches this R. */
  trailAfterR: number | null;
  trailAtrMultiple: number;
  /** Hard time stop, in bars. */
  maxHoldBars: number | null;
  /** Abandon a trade that has not reached `staleMinR` after this many bars. */
  staleAfterBars: number | null;
  staleMinR: number;
}

export interface BacktestConfig {
  symbol: string;
  interval: string;
  marketType: MarketType;
  /** Percent of current equity risked per trade. */
  riskPercent: number;
  initialEquity: number;
  costs: CostConfig;
  management: ManagementConfig;
  lookbackWindow: number;
  /** When a bar touches both stop and target, assume the stop filled first. */
  pessimisticIntrabar: boolean;
  /** Equal time slices reported separately, to expose regime dependence. */
  segments: number;
  /** Notional ceiling as a multiple of equity — a tight stop must not imply 200x. */
  maxNotionalLeverage: number;
  /** Skip signals whose stop sits closer than this percent of price. */
  minStopDistancePercent: number;
}

export interface BacktestTrade {
  strategyId: string;
  label: string;
  side: BacktestSide;
  regime: MarketRegime;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  /** Quantity-weighted average across all scale-out legs. */
  exitPrice: number;
  qty: number;
  initialStop: number;
  riskAmount: number;
  grossPnl: number;
  fees: number;
  funding: number;
  netPnl: number;
  grossR: number;
  netR: number;
  win: boolean;
  holdBars: number;
  exitReason: ExitReason;
  equityAfter: number;
}

export interface PerformanceMetrics {
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  avgR: number;
  expectancyR: number;
  medianR: number;
  totalR: number;
  grossTotalR: number;
  /** Gross R minus net R: what fees, funding and slippage removed. */
  costDragR: number;
  profitFactor: number;
  avgWinR: number;
  avgLossR: number;
  maxDrawdownR: number;
  maxDrawdownPercent: number;
  maxConsecutiveLosses: number;
  avgHoldBars: number;
  finalEquity: number;
  returnPercent: number;
}

export interface MetricsBucket {
  key: string;
  label: string;
  metrics: PerformanceMetrics;
}

export interface SegmentReport {
  index: number;
  from: string;
  to: string;
  metrics: PerformanceMetrics;
}

export interface BacktestReport {
  symbol: string;
  interval: string;
  marketType: MarketType;
  strategy: { id: string; label: string };
  from: string;
  to: string;
  candlesAnalyzed: number;
  fundingSettlements: number;
  overall: PerformanceMetrics;
  byRegime: MetricsBucket[];
  byStrategy: MetricsBucket[];
  bySide: MetricsBucket[];
  bySegment: SegmentReport[];
  trades: BacktestTrade[];
  generatedAt: string;
}
