import type { Candle } from "../types/index";

jest.mock("../services/binance.service", () => ({
  getKlines: jest.fn(),
}));

const BAR_MS = 86_400_000;
const BARS = 80;

const UNIVERSE = ["AAAUSDT", "BBBUSDT", "CCCUSDT", "DDDUSDT"];

/** Per-bar drift, strongest to weakest. */
const RATES: Record<string, number> = {
  AAAUSDT: 0.01,
  BBBUSDT: 0.005,
  CCCUSDT: -0.005,
  DDDUSDT: -0.01,
};

/**
 * Alternating noise on top of the drift. Without it the return series is constant,
 * volatility is zero and the scorer correctly refuses to rank the symbol.
 */
const WIGGLE = 0.004;

/**
 * The service caches by universe and config, which is correct in production but
 * would leak between tests that change what the exchange returns. Reloading the
 * module gives each test an empty cache and a fresh mock.
 */
async function freshService(): Promise<{
  buildBook: typeof import("../services/cross-sectional/signal.service").buildCrossSectionalBook;
  getKlines: jest.Mock;
}> {
  jest.resetModules();

  const binance = await import("../services/binance.service");
  const service = await import(
    "../services/cross-sectional/signal.service"
  );

  return {
    buildBook: service.buildCrossSectionalBook,
    getKlines: binance.getKlines as unknown as jest.Mock,
  };
}

/** Open time of the bar currently forming, so bar boundaries match wall clock. */
function currentBarOpen(): number {
  return Math.floor(Date.now() / BAR_MS) * BAR_MS;
}

function lastClosedBarCloseTime(): number {
  return currentBarOpen() - 1;
}

function candleAt(openTime: number, previousClose: number, close: number): Candle {
  return {
    openTime,
    closeTime: openTime + BAR_MS - 1,
    open: previousClose,
    high: Math.max(previousClose, close),
    low: Math.min(previousClose, close),
    close,
    volume: 1_000,
  };
}

function closesFor(rate: number): number[] {
  return Array.from({ length: BARS }, (_unused, index) => {
    const drift = 100 * (1 + rate) ** index;
    return drift * (1 + (index % 2 === 0 ? WIGGLE : -WIGGLE));
  });
}

/**
 * `BARS` closed bars ending at the last completed boundary. When `formingClose` is
 * given, one more bar is appended that has not closed yet — exactly what Binance
 * returns for the live candle.
 */
function series(rate: number, formingClose?: number): Candle[] {
  const firstOpen = currentBarOpen() - BARS * BAR_MS;
  const closes = closesFor(rate);

  const candles = closes.map((close, index) =>
    candleAt(
      firstOpen + index * BAR_MS,
      index === 0 ? close : closes[index - 1]!,
      close,
    ),
  );

  if (formingClose !== undefined) {
    candles.push(
      candleAt(currentBarOpen(), closes[closes.length - 1]!, formingClose),
    );
  }

  return candles;
}

function shortSeries(): Candle[] {
  const firstOpen = currentBarOpen() - 3 * BAR_MS;

  return [100, 99, 98].map((close, index) =>
    candleAt(firstOpen + index * BAR_MS, close, close),
  );
}

const SETTINGS = {
  symbols: UNIVERSE,
  config: {
    positionsPerLeg: 1,
    weighting: "equal" as const,
    // Rank on raw return so the expected book follows directly from the drifts.
    riskAdjusted: false,
  },
};

describe("buildCrossSectionalBook", () => {
  it("builds a balanced book from the ranking", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockImplementation((symbol: string) =>
      Promise.resolve(series(RATES[symbol]!)),
    );

    const book = await buildBook(SETTINGS);

    expect(
      book.positions.map((position) => [position.symbol, position.side]),
    ).toEqual([
      ["AAAUSDT", "long"],
      ["DDDUSDT", "short"],
    ]);
    expect(book.netExposure).toBeCloseTo(0, 8);
    expect(book.grossExposure).toBeCloseTo(100, 8);
  });

  it("ignores the bar that is still forming", async () => {
    const { buildBook, getKlines } = await freshService();

    // A spike in the unfinished bar would flip DDD to the top if it counted.
    getKlines.mockImplementation((symbol: string) =>
      Promise.resolve(
        series(RATES[symbol]!, symbol === "DDDUSDT" ? 10_000 : undefined),
      ),
    );

    const book = await buildBook(SETTINGS);

    expect(book.asOf).toBe(new Date(lastClosedBarCloseTime()).toISOString());
    expect(
      book.positions.find((position) => position.symbol === "DDDUSDT")!.side,
    ).toBe("short");
  });

  it("prices positions from the last closed bar", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockImplementation((symbol: string) =>
      Promise.resolve(series(RATES[symbol]!, 12_345)),
    );

    const book = await buildBook(SETTINGS);
    const long = book.positions.find(
      (position) => position.symbol === "AAAUSDT",
    )!;

    // The forming bar closed at 12 345 and must not be the reference price.
    expect(long.price).toBeCloseTo(closesFor(RATES.AAAUSDT!).at(-1)!, 8);
  });

  it("converts weights into notional and quantity for the given capital", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockImplementation((symbol: string) =>
      Promise.resolve(series(RATES[symbol]!)),
    );

    const book = await buildBook({ ...SETTINGS, capital: 8_000 });

    expect(book.positions).toHaveLength(2);

    for (const position of book.positions) {
      expect(position.notional).toBeCloseTo(
        (position.allocationPercent / 100) * 8_000,
        8,
      );
      expect(position.quantity).toBeCloseTo(
        position.notional / position.price,
        8,
      );
    }
  });

  it("reports the whole ranking and flags which symbols made the book", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockImplementation((symbol: string) =>
      Promise.resolve(series(RATES[symbol]!)),
    );

    const book = await buildBook(SETTINGS);

    expect(book.ranking.map((entry) => entry.symbol)).toEqual(UNIVERSE);
    expect(book.ranking.map((entry) => entry.rank)).toEqual([1, 2, 3, 4]);
    expect(
      book.ranking.filter((entry) => entry.inBook).map((entry) => entry.symbol),
    ).toEqual(["AAAUSDT", "DDDUSDT"]);
  });

  it("skips symbols whose history is too short to rank", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockImplementation((symbol: string) =>
      Promise.resolve(
        symbol === "DDDUSDT" ? shortSeries() : series(RATES[symbol]!),
      ),
    );

    const book = await buildBook(SETTINGS);

    expect(book.skippedSymbols).toEqual(["DDDUSDT"]);
    expect(book.ranked).toBe(3);
  });

  it("keeps going when a symbol's request fails", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockImplementation((symbol: string) =>
      symbol === "BBBUSDT"
        ? Promise.reject(new Error("429"))
        : Promise.resolve(series(RATES[symbol]!)),
    );

    const book = await buildBook(SETTINGS);

    expect(book.skippedSymbols).toEqual(["BBBUSDT"]);
    expect(book.positions).toHaveLength(2);
  });

  it("fails loudly when the whole universe is unavailable", async () => {
    const { buildBook, getKlines } = await freshService();
    getKlines.mockRejectedValue(new Error("network down"));

    await expect(buildBook(SETTINGS)).rejects.toThrow(
      /narx ma'lumoti olinmadi/,
    );
  });
});
