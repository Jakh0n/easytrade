import type { CrossSectionalConfig } from "../../services/cross-sectional/types";
import type { Candle, FundingRate, MarketType } from "../../types/index";
import type { EquityMetrics, EquityPoint, MonthlyReturn } from "../equity-metrics";
import type { CostConfig } from "../types";

export interface CrossSectionalBacktestConfig {
  interval: string;
  marketType: MarketType;
  initialEquity: number;
  costs: CostConfig;
  strategy: CrossSectionalConfig;
  /** Equal time slices reported separately, to expose period dependence. */
  segments: number;
}

export interface RebalanceRecord {
  time: number;
  equity: number;
  longs: string[];
  shorts: string[];
  /** Absolute notional traded to reach the target book. */
  turnover: number;
  transactionCost: number;
  skipReason: string | null;
}

export interface SymbolAttribution {
  symbol: string;
  netPnl: number;
  grossPnl: number;
  funding: number;
  barsHeldLong: number;
  barsHeldShort: number;
}

export interface LegAttribution {
  leg: "long" | "short";
  grossPnl: number;
  funding: number;
  netPnl: number;
}

export interface CrossSectionalSegment {
  index: number;
  from: string;
  to: string;
  metrics: EquityMetrics;
}

export interface CrossSectionalReport {
  interval: string;
  marketType: MarketType;
  strategy: { id: string; label: string };
  config: CrossSectionalConfig;
  from: string;
  to: string;
  symbols: string[];
  bars: number;
  rebalances: number;
  rebalancesSkipped: number;
  totalFees: number;
  totalFunding: number;
  totalTurnover: number;
  metrics: EquityMetrics;
  equityCurve: EquityPoint[];
  monthly: MonthlyReturn[];
  byLeg: LegAttribution[];
  bySymbol: SymbolAttribution[];
  bySegment: CrossSectionalSegment[];
  rebalanceLog: RebalanceRecord[];
  generatedAt: string;
}

export interface RunCrossSectionalParams {
  candlesBySymbol: Map<string, Candle[]>;
  fundingBySymbol: Map<string, FundingRate[]>;
  config: CrossSectionalBacktestConfig;
}
