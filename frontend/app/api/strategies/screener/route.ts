import { createRouteHandler, json } from "@/lib/server/http/route";
import { runStrategyScreener } from "@/lib/server/services/strategy-screener.service";
import {
  strategyScreenerQuerySchema,
  type StrategyScreenerQuery,
} from "@/lib/server/validators/market.validator";

export const GET = createRouteHandler(
  async (ctx) => {
    const { strategyId, marketType, limit } =
      ctx.query as StrategyScreenerQuery;

    const result = await runStrategyScreener(strategyId, marketType, limit);
    return json(result);
  },
  { querySchema: strategyScreenerQuerySchema },
);
