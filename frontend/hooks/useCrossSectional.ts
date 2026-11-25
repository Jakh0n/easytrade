"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchCrossSectionalBook } from "@/lib/api";
import type { CrossSectionalParams } from "@/lib/api";

/**
 * The book only changes when a bar closes, so a short stale time would refetch
 * without ever producing a different answer.
 */
const STALE_TIME_MS = 10 * 60_000;

export function useCrossSectionalBook(params: CrossSectionalParams) {
  return useQuery({
    queryKey: [
      "cross-sectional",
      params.interval,
      params.marketType,
      params.capital,
      params.positionsPerLeg,
      params.grossLeverage,
      params.exposure,
    ],
    queryFn: () => fetchCrossSectionalBook(params),
    staleTime: STALE_TIME_MS,
  });
}
