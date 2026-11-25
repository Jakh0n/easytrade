import { createRouteHandler, json } from "@/lib/server/http/route";
import { buildEmaSmcAnalysis } from "@/lib/server/services/ema-smc.strategy.service";
import { buildFqAnalysis } from "@/lib/server/services/fq.strategy.service";
import { buildLuxSmcAnalysis } from "@/lib/server/services/lux-smc.strategy.service";
import {
  strategyAnalyzeBodySchema,
  type StrategyAnalyzeBody,
} from "@/lib/server/validators/market.validator";
import { AppError } from "@/lib/server/utils/AppError";

export const POST = createRouteHandler(
  async (ctx) => {
    const { strategyId, symbol, marketType } =
      ctx.body as StrategyAnalyzeBody;

    if (strategyId === "ema_smc") {
      return json(await buildEmaSmcAnalysis(symbol, marketType));
    }

    if (strategyId === "lux_smc") {
      return json(await buildLuxSmcAnalysis(symbol, marketType));
    }

    if (strategyId === "fq_v3") {
      return json(await buildFqAnalysis(symbol, marketType));
    }

    throw new AppError("Strategiya topilmadi", 404);
  },
  { bodySchema: strategyAnalyzeBodySchema },
);
