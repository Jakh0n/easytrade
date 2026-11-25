import { apiFetch } from "./client";
import type { CrossSectionalBook, CrossSectionalParams } from "./types";

export function fetchCrossSectionalBook(
  params: CrossSectionalParams = {},
): Promise<CrossSectionalBook> {
  return apiFetch<CrossSectionalBook>("/api/cross-sectional", {
    query: {
      interval: params.interval,
      marketType: params.marketType,
      capital: params.capital,
      positionsPerLeg: params.positionsPerLeg,
      grossLeverage: params.grossLeverage,
      exposure: params.exposure,
    },
  });
}
