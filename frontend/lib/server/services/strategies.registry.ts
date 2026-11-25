export type StrategyId = "ema_smc" | "lux_smc" | "fq_v3";

export interface StrategyDefinition {
  id: StrategyId;
  name: string;
  shortName: string;
  description: string;
  timeframes: string;
  checklist: string[];
  minRiskReward: number;
  riskPercent: number;
}

export const STRATEGIES: StrategyDefinition[] = [
  {
    id: "ema_smc",
    name: "EMA + SMC",
    shortName: "EMA + SMC",
    description:
      "4H EMA 200 trend, kunlik likvidlik darajalari (PDH/PDL/EQH/EQL), likvidlik sweep, 5M BOS/CHoCH tasdiqlash va FVG/OB kirish.",
    timeframes: "4H trend · 1D darajalar · 5M kirish",
    checklist: [
      "EMA 200 trendni tasdiqlaydi",
      "Likvidlik sweep",
      "BOS yoki CHoCH tasdiqlangan",
      "FVG yoki OB da kirish",
      "Har bir savdoda 1% risk",
      "Minimal R:R = 1:2",
    ],
    minRiskReward: 2,
    riskPercent: 1,
  },
  {
    id: "lux_smc",
    name: "Smart Money Concepts",
    shortName: "SMC + OB",
    description:
      "Swing va ichki BOS/CHoCH, order block, birinchi retest BUY/SELL signal, FVG, EQH/EQL va premium/discount zonasi. Kirish OB qayta testda, chiqish SL/TP da.",
    timeframes: "1H struktura · OB retest kirish",
    checklist: [
      "Swing BOS yoki CHoCH",
      "Internal struktura tasdiqlashi",
      "Mitigatsiya qilinmagan Order Block",
      "Narx OB zonasiga qaytdi (BUY/SELL)",
      "Long — discount, short — premium",
      "Minimal R:R = 1:2",
    ],
    minRiskReward: 2,
    riskPercent: 1,
  },
  {
    id: "fq_v3",
    name: "FQ Strategy v3 (Swing)",
    shortName: "FQ v3",
    description:
      "EMA 20/50/200 trend + 4H EMA 200 filtri, EMA 20 ga pullback yoki hajmli breakout, ADX/DI va cho'zilish filtrlari. Stop swing + ATR bufer, TP1 = 1R, TP2 = 2.5R.",
    timeframes: "4H trend filtri · 1H kirish",
    checklist: [
      "EMA 50 > EMA 200 (long) yoki aksincha",
      "4H EMA 200 bir xil yo'nalishda",
      "ADX ≥ 20 va DI mos",
      "EMA 20 ga pullback yoki breakout",
      "Stop ≤ 3 ATR",
      "TP1 1R (50%), TP2 2.5R",
    ],
    minRiskReward: 2.5,
    riskPercent: 1,
  },
];

export function getStrategy(id: string): StrategyDefinition | undefined {
  return STRATEGIES.find((s) => s.id === id);
}
