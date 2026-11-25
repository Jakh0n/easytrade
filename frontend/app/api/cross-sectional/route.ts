import { createRouteHandler, json } from "@/lib/server/http/route";
import { buildCrossSectionalBook } from "@/lib/server/services/cross-sectional/signal.service";
import {
  crossSectionalQuerySchema,
  type CrossSectionalQuery,
} from "@/lib/server/validators/cross-sectional.validator";

export const GET = createRouteHandler(
  async (ctx) => {
    const {
      interval,
      marketType,
      capital,
      positionsPerLeg,
      grossLeverage,
      exposure,
    } = ctx.query as CrossSectionalQuery;

    const book = await buildCrossSectionalBook({
      interval,
      marketType,
      capital,
      config: { positionsPerLeg, grossLeverage, exposure },
    });

    return json(book);
  },
  { querySchema: crossSectionalQuerySchema },
);
