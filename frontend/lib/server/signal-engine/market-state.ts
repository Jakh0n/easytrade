/** Live persistence of the MarketContext for the website (/engine market panels). */
import { EngineMarketStateModel } from "../models/EngineMarketState";
import type { BtcTriggerState, MarketContext, RsWatchEntry } from "./types";

const KEY = "engine";

export async function saveMarketState(ctx: MarketContext): Promise<void> {
  if (!ctx.btc15m.length) return;
  await EngineMarketStateModel.updateOne(
    { key: KEY },
    { $set: { rsWatchlist: ctx.rsWatchlist, btcTrigger: ctx.btcTrigger, updatedAt: new Date(ctx.now) } },
    { upsert: true },
  );
}

export interface MarketStateResponse {
  updatedAt: string | null;
  btcTrigger: BtcTriggerState | null;
  rsWatchlist: RsWatchEntry[];
}

export async function getMarketState(): Promise<MarketStateResponse> {
  const doc = await EngineMarketStateModel.findOne({ key: KEY }).lean();
  const now = Date.now();
  return {
    updatedAt: doc?.updatedAt ? doc.updatedAt.toISOString() : null,
    btcTrigger: (doc?.btcTrigger as BtcTriggerState | null) ?? null,
    rsWatchlist: ((doc?.rsWatchlist as RsWatchEntry[] | undefined) ?? []).filter((e) => e.expiresAt > now),
  };
}
