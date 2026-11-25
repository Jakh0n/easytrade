import {
  alignUniverse,
  closesUpTo,
} from "../backtest/cross-sectional/align";
import type { Candle } from "../types/index";
import { seriesFromCloses } from "./helpers/candles";

/** Drops the candle at `position`, mimicking an exchange gap. */
function withGap(candles: Candle[], position: number): Candle[] {
  return candles.filter((_unused, index) => index !== position);
}

describe("alignUniverse", () => {
  it("builds one grid covering every symbol's bars", () => {
    const universe = alignUniverse(
      new Map([
        ["OLD", seriesFromCloses([10, 11, 12, 13])],
        ["NEW", seriesFromCloses([50, 51], 2)],
      ]),
    );

    expect(universe.times).toHaveLength(4);
    expect(universe.closes.get("NEW")).toEqual([NaN, NaN, 50, 51]);
  });

  it("leaves no candle where a symbol was not yet listed", () => {
    const universe = alignUniverse(
      new Map([
        ["OLD", seriesFromCloses([10, 11, 12])],
        ["NEW", seriesFromCloses([50], 2)],
      ]),
    );

    const slots = universe.candles.get("NEW")!;

    expect(slots[0]).toBeNull();
    expect(slots[1]).toBeNull();
    expect(slots[2]?.close).toBe(50);
  });

  it("carries the last close across a missing bar so a gap is not a price move", () => {
    const universe = alignUniverse(
      new Map([
        ["FULL", seriesFromCloses([10, 11, 12, 13])],
        ["GAPPY", withGap(seriesFromCloses([20, 21, 22, 23]), 2)],
      ]),
    );

    expect(universe.closes.get("GAPPY")).toEqual([20, 21, 21, 23]);
    expect(universe.candles.get("GAPPY")![2]).toBeNull();
  });
});

describe("closesUpTo", () => {
  it("never reveals a close past the requested index", () => {
    const universe = alignUniverse(
      new Map([["A", seriesFromCloses([10, 11, 12, 13, 14])]]),
    );

    expect(closesUpTo(universe, 2).get("A")).toEqual([10, 11, 12]);
  });

  it("omits symbols that have no price yet at that index", () => {
    const universe = alignUniverse(
      new Map([
        ["OLD", seriesFromCloses([10, 11, 12, 13])],
        ["NEW", seriesFromCloses([50, 51], 2)],
      ]),
    );

    expect(Array.from(closesUpTo(universe, 1).keys())).toEqual(["OLD"]);
    expect(Array.from(closesUpTo(universe, 3).keys())).toEqual(["OLD", "NEW"]);
  });

  it("trims the pre-listing padding so a window never starts on NaN", () => {
    const universe = alignUniverse(
      new Map([
        ["OLD", seriesFromCloses([10, 11, 12, 13])],
        ["NEW", seriesFromCloses([50, 51], 2)],
      ]),
    );

    expect(closesUpTo(universe, 3).get("NEW")).toEqual([50, 51]);
  });
});
