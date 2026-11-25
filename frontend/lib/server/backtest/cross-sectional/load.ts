import type { Candle, FundingRate, MarketType } from "../../types/index";
import { loadCandleHistory, loadFundingHistory } from "../history";

/**
 * Universe history loader.
 *
 * A symbol with too little history is dropped rather than padded: a cross-
 * sectional ranking that includes a pair with three weeks of data compares a
 * fully-formed trend against noise.
 */

export interface LoadUniverseParams {
  symbols: string[];
  interval: string;
  marketType: MarketType;
  from: number;
  to: number;
  withFunding: boolean;
  minBars: number;
  onSymbol?: (symbol: string, position: number, total: number) => void;
}

export interface UniverseHistory {
  candlesBySymbol: Map<string, Candle[]>;
  fundingBySymbol: Map<string, FundingRate[]>;
  skipped: Array<{ symbol: string; reason: string }>;
}

export async function loadUniverseHistory(
  params: LoadUniverseParams,
): Promise<UniverseHistory> {
  const candlesBySymbol = new Map<string, Candle[]>();
  const fundingBySymbol = new Map<string, FundingRate[]>();
  const skipped: Array<{ symbol: string; reason: string }> = [];

  for (const [position, symbol] of params.symbols.entries()) {
    params.onSymbol?.(symbol, position + 1, params.symbols.length);

    try {
      const candles = await loadCandleHistory({
        symbol,
        interval: params.interval,
        marketType: params.marketType,
        from: params.from,
        to: params.to,
      });

      if (candles.length < params.minBars) {
        skipped.push({
          symbol,
          reason: `tarix qisqa (${candles.length} bar)`,
        });
        continue;
      }

      candlesBySymbol.set(symbol, candles);

      if (params.marketType === "futures" && params.withFunding) {
        fundingBySymbol.set(
          symbol,
          await loadFundingHistory(symbol, {
            from: params.from,
            to: params.to,
          }),
        );
      }
    } catch (error) {
      skipped.push({
        symbol,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (candlesBySymbol.size === 0) {
    throw new Error("Hech bir juftlik uchun tarix yuklanmadi");
  }

  return { candlesBySymbol, fundingBySymbol, skipped };
}
