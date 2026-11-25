import {
  rankUniverse,
  requiredHistoryBars,
  resolveCrossSectionalConfig,
  returnVolatility,
  scoreSymbol,
} from "../services/cross-sectional/index";
import type { CrossSectionalConfig } from "../services/cross-sectional/types";

const BASE: Partial<CrossSectionalConfig> = {
  lookbackBars: 4,
  skipRecentBars: 0,
  volatilityBars: 4,
  riskAdjusted: false,
};

function config(overrides: Partial<CrossSectionalConfig> = {}) {
  return resolveCrossSectionalConfig({ ...BASE, ...overrides });
}

/** Equal absolute steps, so bar returns differ slightly and volatility is real. */
function linear(start: number, step: number, count: number): number[] {
  return Array.from({ length: count }, (_unused, index) => start + index * step);
}

describe("requiredHistoryBars", () => {
  it("covers the longer of the momentum and volatility windows", () => {
    expect(requiredHistoryBars(config({ lookbackBars: 30, volatilityBars: 60 }))).toBe(
      61,
    );
    expect(
      requiredHistoryBars(
        config({ lookbackBars: 30, skipRecentBars: 5, volatilityBars: 10 }),
      ),
    ).toBe(36);
  });
});

describe("returnVolatility", () => {
  it("is zero-free and positive for a non-constant series", () => {
    expect(returnVolatility(linear(100, 1, 5), 4)).toBeGreaterThan(0);
  });

  it("is NaN when the window is longer than the data", () => {
    expect(returnVolatility([100, 101], 5)).toBeNaN();
  });

  it("is zero for a perfectly constant series", () => {
    expect(returnVolatility([100, 100, 100, 100, 100], 4)).toBe(0);
  });
});

describe("scoreSymbol", () => {
  it("measures the return across the lookback window", () => {
    const score = scoreSymbol("AAA", linear(100, 1, 5), config());

    expect(score).not.toBeNull();
    expect(score!.rawReturn).toBeCloseTo(0.04, 10);
  });

  it("excludes the most recent bars when a skip is configured", () => {
    // The final close is 105, but with one bar skipped the window ends at 104.
    const score = scoreSymbol(
      "AAA",
      linear(100, 1, 6),
      config({ skipRecentBars: 1 }),
    );

    expect(score!.rawReturn).toBeCloseTo(0.04, 10);
  });

  it("returns null when history is shorter than the required window", () => {
    expect(scoreSymbol("AAA", linear(100, 1, 4), config())).toBeNull();
  });

  it("returns null when volatility cannot be estimated", () => {
    expect(
      scoreSymbol("AAA", [100, 100, 100, 100, 100], config()),
    ).toBeNull();
  });

  it("divides the return by volatility when risk adjustment is on", () => {
    const closes = linear(100, 1, 5);
    const plain = scoreSymbol("AAA", closes, config())!;
    const adjusted = scoreSymbol(
      "AAA",
      closes,
      config({ riskAdjusted: true }),
    )!;

    expect(adjusted.score).toBeCloseTo(plain.rawReturn / plain.volatility, 10);
  });

  it("prefers the steadier of two symbols with the same return", () => {
    const steady = [100, 102, 104, 106, 108];
    const erratic = [100, 112, 96, 110, 108];
    const settings = config({ riskAdjusted: true });

    const steadyScore = scoreSymbol("STEADY", steady, settings)!;
    const erraticScore = scoreSymbol("ERRATIC", erratic, settings)!;

    expect(steadyScore.rawReturn).toBeCloseTo(erraticScore.rawReturn, 10);
    expect(steadyScore.score).toBeGreaterThan(erraticScore.score);
  });
});

describe("rankUniverse", () => {
  it("orders symbols from strongest to weakest", () => {
    const ranked = rankUniverse(
      new Map([
        ["WEAK", linear(100, -1, 5)],
        ["STRONG", linear(100, 3, 5)],
        ["MID", linear(100, 1, 5)],
      ]),
      config(),
    );

    expect(ranked.map((item) => item.symbol)).toEqual([
      "STRONG",
      "MID",
      "WEAK",
    ]);
  });

  it("centres scores on the universe median", () => {
    const ranked = rankUniverse(
      new Map([
        ["A", linear(100, 1, 5)],
        ["B", linear(100, 2, 5)],
        ["C", linear(100, 3, 5)],
      ]),
      config(),
    );

    // The median symbol is average by definition, not strong.
    expect(ranked[1]!.score).toBeCloseTo(0, 10);
    expect(ranked[0]!.score).toBeGreaterThan(0);
    expect(ranked[2]!.score).toBeLessThan(0);
  });

  it("still centres when the whole universe rallies together", () => {
    const ranked = rankUniverse(
      new Map([
        ["A", linear(100, 8, 5)],
        ["B", linear(100, 9, 5)],
        ["C", linear(100, 10, 5)],
      ]),
      config(),
    );

    expect(ranked.every((item) => item.rawReturn > 0.3)).toBe(true);
    expect(ranked[2]!.score).toBeLessThan(0);
  });

  it("drops symbols without enough history instead of ranking them low", () => {
    const ranked = rankUniverse(
      new Map([
        ["FULL", linear(100, 1, 5)],
        ["NEW", linear(100, 1, 3)],
      ]),
      config(),
    );

    expect(ranked.map((item) => item.symbol)).toEqual(["FULL"]);
  });
});
