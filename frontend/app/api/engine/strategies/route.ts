import { z } from "zod";
import { createRouteHandler, json } from "@/lib/server/http/route";
import { STRATEGY_LABELS, type StrategyName } from "@/lib/server/signal-engine/config";
import { setStrategyToggles } from "@/lib/server/signal-engine/settings";

const names = Object.keys(STRATEGY_LABELS) as [StrategyName, ...StrategyName[]];
const bodySchema = z.object({ strategies: z.partialRecord(z.enum(names), z.boolean()) });

/** PATCH /api/engine/strategies { strategies: { session_breakout: false } } — turn strategies on/off (next cron run). */
export const PATCH = createRouteHandler(
  async (ctx) => {
    const { strategies } = ctx.body as z.infer<typeof bodySchema>;
    return json({ strategies: await setStrategyToggles(strategies) });
  },
  { auth: true, requireDb: true, bodySchema },
);
