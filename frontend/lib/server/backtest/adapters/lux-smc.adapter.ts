import {
  analyzeLuxSmc,
  zoneAllowsSide,
  type LuxSmcTradeSetup,
} from "../../services/lux-smc";
import type { MarketType } from "../../types/index";
import type {
  StrategyAdapter,
  StrategyAdapterFactory,
  StrategySignal,
} from "../types";

const WARMUP_BARS = 250;
const MIN_RISK_REWARD = 2;

function isTradableSetup(
  setup: LuxSmcTradeSetup,
  marketType: MarketType,
): boolean {
  if (setup.riskReward < MIN_RISK_REWARD) return false;
  if (!zoneAllowsSide(setup.type, setup.zone)) return false;
  if (marketType === "spot" && setup.type === "sell") return false;
  if (setup.type === "buy" && setup.swingTrend === "bearish") return false;
  if (setup.type === "sell" && setup.swingTrend === "bullish") return false;
  return true;
}

function toSignal(setup: LuxSmcTradeSetup): StrategySignal {
  return {
    side: setup.type === "buy" ? "long" : "short",
    stopLoss: setup.stopLoss,
    takeProfits: [{ price: setup.takeProfit, fraction: 1 }],
    strategyId: "lux_smc",
    label: `${setup.type.toUpperCase()} ${setup.scope} OB`,
  };
}

/**
 * Precomputes causal OB-retest setups once, then looks them up by bar index.
 * `analyzeLuxSmc` only reads candles up to the current bar, so this has no
 * look-ahead relative to evaluating the same window on every tick.
 */
export function createLuxSmcAdapterFactory(): StrategyAdapterFactory {
  return (candles, marketType: MarketType): StrategyAdapter => {
    const snapshot = analyzeLuxSmc(candles);
    const byIndex = new Map<number, LuxSmcTradeSetup>();

    for (const setup of snapshot.setups) {
      if (!isTradableSetup(setup, marketType)) continue;
      byIndex.set(setup.barIndex, setup);
    }

    return {
      id: "lux_smc",
      label: "Smart Money Concepts (OB retest)",
      warmupBars: WARMUP_BARS,
      evaluate(context): StrategySignal | null {
        const setup = byIndex.get(context.index);
        return setup ? toSignal(setup) : null;
      },
    };
  };
}
