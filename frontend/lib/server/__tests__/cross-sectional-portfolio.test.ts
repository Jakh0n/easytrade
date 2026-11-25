import { buildTargets } from "../services/cross-sectional/portfolio";
import { resolveCrossSectionalConfig } from "../services/cross-sectional/index";
import type {
  CrossSectionalConfig,
  MomentumScore,
} from "../services/cross-sectional/types";

const TIME = Date.UTC(2024, 0, 10);

function config(overrides: Partial<CrossSectionalConfig> = {}) {
  return resolveCrossSectionalConfig({
    positionsPerLeg: 2,
    grossLeverage: 1,
    weighting: "equal",
    minAbsScore: 0,
    ...overrides,
  });
}

/** Ranking already sorted strongest to weakest, as `rankUniverse` returns it. */
function ranked(
  entries: Array<[symbol: string, score: number, volatility?: number]>,
): MomentumScore[] {
  return entries.map(([symbol, score, volatility]) => ({
    symbol,
    rawReturn: score,
    volatility: volatility ?? 0.02,
    score,
  }));
}

const SIX = ranked([
  ["A", 0.9],
  ["B", 0.5],
  ["C", 0.1],
  ["D", -0.1],
  ["E", -0.5],
  ["F", -0.9],
]);

function sumWeights(
  positions: Array<{ side: "long" | "short"; weight: number }>,
  side: "long" | "short",
): number {
  return positions
    .filter((position) => position.side === side)
    .reduce((total, position) => total + position.weight, 0);
}

describe("buildTargets", () => {
  it("longs the strongest and shorts the weakest", () => {
    const targets = buildTargets(TIME, SIX, config());

    expect(
      targets.positions
        .filter((position) => position.side === "long")
        .map((position) => position.symbol),
    ).toEqual(["A", "B"]);
    expect(
      targets.positions
        .filter((position) => position.side === "short")
        .map((position) => position.symbol),
    ).toEqual(["F", "E"]);
  });

  it("splits gross leverage evenly across the two legs", () => {
    const targets = buildTargets(TIME, SIX, config({ grossLeverage: 2 }));

    expect(sumWeights(targets.positions, "long")).toBeCloseTo(1, 10);
    expect(sumWeights(targets.positions, "short")).toBeCloseTo(-1, 10);
  });

  it("keeps the book market neutral by construction", () => {
    const targets = buildTargets(TIME, SIX, config({ grossLeverage: 1.5 }));
    const net = targets.positions.reduce(
      (total, position) => total + position.weight,
      0,
    );

    expect(net).toBeCloseTo(0, 10);
  });

  it("sizes inversely to volatility without breaking leg balance", () => {
    const targets = buildTargets(
      TIME,
      ranked([
        ["A", 0.9, 0.01],
        ["B", 0.5, 0.04],
        ["E", -0.5, 0.02],
        ["F", -0.9, 0.02],
      ]),
      config({ weighting: "inverse_vol" }),
    );

    const longs = targets.positions.filter(
      (position) => position.side === "long",
    );
    const quiet = longs.find((position) => position.symbol === "A")!;
    const wild = longs.find((position) => position.symbol === "B")!;

    // A is four times less volatile, so it carries four times the notional.
    expect(quiet.weight / wild.weight).toBeCloseTo(4, 6);
    expect(sumWeights(targets.positions, "long")).toBeCloseTo(0.5, 10);
    expect(sumWeights(targets.positions, "short")).toBeCloseTo(-0.5, 10);
  });

  it("truncates both legs to the same length when only one side qualifies", () => {
    const targets = buildTargets(
      TIME,
      ranked([
        ["A", 0.9],
        ["B", 0.8],
        ["C", 0.4],
        ["D", 0.3],
        ["E", 0.2],
        ["F", -0.6],
      ]),
      config({ minAbsScore: 0.5 }),
    );

    // Two symbols clear the long threshold but only one clears the short side,
    // so the book holds one of each rather than tilting long.
    expect(targets.positions).toHaveLength(2);
    expect(sumWeights(targets.positions, "long")).toBeCloseTo(0.5, 10);
    expect(sumWeights(targets.positions, "short")).toBeCloseTo(-0.5, 10);
  });

  it("takes no position when no score clears the threshold", () => {
    const targets = buildTargets(
      TIME,
      ranked([
        ["A", 0.1],
        ["B", 0.05],
        ["C", -0.05],
        ["D", -0.1],
      ]),
      config({ minAbsScore: 0.5 }),
    );

    expect(targets.positions).toEqual([]);
    expect(targets.skipReason).toBe("scores_too_weak");
  });

  it("refuses to rank a universe smaller than both legs together", () => {
    const targets = buildTargets(
      TIME,
      ranked([
        ["A", 0.9],
        ["B", -0.9],
      ]),
      config({ positionsPerLeg: 2 }),
    );

    expect(targets.skipReason).toBe("universe_too_small");
  });

  it("uses the full gross on one side in long-only mode", () => {
    const targets = buildTargets(
      TIME,
      SIX,
      config({ exposure: "long_only" }),
    );

    expect(targets.positions.every((position) => position.side === "long")).toBe(
      true,
    );
    expect(sumWeights(targets.positions, "long")).toBeCloseTo(1, 10);
  });

  it("uses the full gross on one side in short-only mode", () => {
    const targets = buildTargets(
      TIME,
      SIX,
      config({ exposure: "short_only" }),
    );

    expect(
      targets.positions.every((position) => position.side === "short"),
    ).toBe(true);
    expect(sumWeights(targets.positions, "short")).toBeCloseTo(-1, 10);
  });
});
