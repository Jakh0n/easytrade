export type SmcBias = "bullish" | "bearish";
export type StructureKind = "bos" | "choch";
export type StructureScope = "internal" | "swing";
export type EqualKind = "eqh" | "eql";
export type ValueZone = "premium" | "equilibrium" | "discount";
export type ObSignalType = "buy" | "sell";
export type ObFilter = "atr" | "range";
export type ObMitigation = "highlow" | "close";

export interface LuxSmcConfig {
  swingSize: number;
  internalSize: number;
  equalLength: number;
  equalThreshold: number;
  atrPeriod: number;
  obFilter: ObFilter;
  obMitigation: ObMitigation;
  useCloseForSignal: boolean;
  maxOrderBlocks: number;
  confluenceFilter: boolean;
  detectFvg: boolean;
}

export const DEFAULT_LUX_SMC_CONFIG: LuxSmcConfig = {
  swingSize: 50,
  internalSize: 5,
  equalLength: 3,
  equalThreshold: 0.1,
  atrPeriod: 200,
  obFilter: "atr",
  obMitigation: "highlow",
  useCloseForSignal: false,
  maxOrderBlocks: 100,
  confluenceFilter: false,
  detectFvg: true,
};

export interface StructureEvent {
  kind: StructureKind;
  bias: SmcBias;
  scope: StructureScope;
  level: number;
  barIndex: number;
  time: number;
}

export interface OrderBlockZone {
  bias: SmcBias;
  scope: StructureScope;
  high: number;
  low: number;
  barIndex: number;
  time: number;
  signalled: boolean;
}

export interface ObRetestSignal {
  type: ObSignalType;
  scope: StructureScope;
  high: number;
  low: number;
  barIndex: number;
  time: number;
}

export interface EqualLevel {
  kind: EqualKind;
  level: number;
  barIndex: number;
  time: number;
}

export interface FairValueGapZone {
  bias: SmcBias;
  top: number;
  bottom: number;
  barIndex: number;
  time: number;
}

export interface TrailingExtremes {
  top: number;
  bottom: number;
  topTime: number;
  bottomTime: number;
}

export interface LuxSmcTradeSetup {
  barIndex: number;
  time: number;
  type: ObSignalType;
  scope: StructureScope;
  high: number;
  low: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  zone: ValueZone | null;
  swingTrend: SmcBias | null;
}

export interface LuxSmcSnapshot {
  swingTrend: SmcBias | null;
  internalTrend: SmcBias | null;
  structures: StructureEvent[];
  orderBlocks: OrderBlockZone[];
  signals: ObRetestSignal[];
  setups: LuxSmcTradeSetup[];
  equalLevels: EqualLevel[];
  fairValueGaps: FairValueGapZone[];
  trailing: TrailingExtremes | null;
  zone: ValueZone | null;
}
