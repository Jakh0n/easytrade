import { z } from "zod";

/**
 * Only the knobs a user should touch are exposed. Lookback, skip and volatility
 * windows stay fixed at the values the backtest validated — letting them be tuned
 * from a URL would invite exactly the curve fitting the research warns about.
 */
export const crossSectionalQuerySchema = z.object({
  interval: z.enum(["4h", "1d"]).default("1d"),
  marketType: z.enum(["spot", "futures"]).default("futures"),
  capital: z.coerce
    .number()
    .positive("capital musbat bo'lishi kerak")
    .default(10_000),
  positionsPerLeg: z.coerce
    .number()
    .int()
    .min(2, "har legda kamida 2 pozitsiya bo'lishi kerak")
    .max(8, "har legda 8 dan ko'p pozitsiya diversifikatsiyani yo'qotadi")
    .default(4),
  grossLeverage: z.coerce
    .number()
    .positive()
    .max(3, "gross leverage 3x dan oshmasligi kerak")
    .default(1),
  exposure: z
    .enum(["market_neutral", "long_only", "short_only"])
    .default("market_neutral"),
});

export type CrossSectionalQuery = z.infer<typeof crossSectionalQuerySchema>;
