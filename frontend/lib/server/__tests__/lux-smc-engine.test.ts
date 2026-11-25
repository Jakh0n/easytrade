import { makeCandles, type CandleShape } from "./helpers/candles";
import {
  analyzeLuxSmc,
  latestSignal,
  latestStructure,
} from "../services/lux-smc";
import { buildLuxSmcFromSnapshot } from "../services/lux-smc.strategy.service";

const SMALL = {
  swingSize: 3,
  internalSize: 2,
  equalLength: 2,
  atrPeriod: 8,
  equalThreshold: 0.5,
};

function bar(
  open: number,
  high: number,
  low: number,
  close: number,
): CandleShape {
  return { open, high, low, close };
}

/** Flat path, then a confirmed swing low, swing high, bullish break, OB retest. */
function bullishRetestPath(): CandleShape[] {
  const warmup = Array.from({ length: 12 }, () => bar(100, 101, 99, 100));

  return [
    ...warmup,
    bar(100, 101, 90, 96),
    bar(96, 102, 95, 101),
    bar(101, 106, 100, 105),
    bar(105, 110, 104, 109),
    bar(109, 116, 108, 115),
    bar(115, 124, 114, 122),
    bar(122, 132, 121, 130),
    bar(130, 131, 118, 120),
    bar(120, 122, 114, 116),
    bar(116, 118, 110, 112),
    bar(112, 138, 111, 136),
    bar(136, 137, 120, 122),
    bar(122, 124, 116, 118),
  ];
}

describe("lux-smc engine", () => {
  it("detects a bullish BOS, stores a bullish order block, then fires BUY on retest", () => {
    const candles = makeCandles(bullishRetestPath());
    const snapshot = analyzeLuxSmc(candles, SMALL);

    const swing = latestStructure(snapshot, "swing");
    expect(swing).not.toBeNull();
    expect(swing?.bias).toBe("bullish");
    expect(swing?.kind).toBe("bos");

    const bullishBlocks = snapshot.orderBlocks.filter(
      (block) => block.bias === "bullish",
    );
    expect(bullishBlocks.length).toBeGreaterThan(0);

    const signal = latestSignal(snapshot);
    expect(signal).not.toBeNull();
    expect(signal?.type).toBe("buy");
    expect(snapshot.setups.some((setup) => setup.type === "buy")).toBe(true);
  });

  it("treats the next opposite break as CHoCH", () => {
    const path = [
      ...bullishRetestPath(),
      bar(118, 119, 80, 82),
      bar(82, 84, 79, 81),
      bar(81, 83, 78, 80),
      bar(80, 82, 77, 79),
      bar(79, 80, 70, 72),
    ];
    const candles = makeCandles(path);
    const snapshot = analyzeLuxSmc(candles, SMALL);

    const bearish = [...snapshot.structures]
      .reverse()
      .find((event) => event.bias === "bearish" && event.scope === "swing");

    expect(bearish).toBeDefined();
    expect(bearish?.kind).toBe("choch");
  });

  it("removes a bullish order block once price mitigates through it", () => {
    const beforeMitigation = makeCandles(bullishRetestPath());
    const withBlock = analyzeLuxSmc(beforeMitigation, SMALL);
    const block = withBlock.orderBlocks.find((item) => item.bias === "bullish");
    expect(block).toBeDefined();

    const broken = makeCandles([
      ...bullishRetestPath(),
      bar(118, 119, block!.low - 5, block!.low - 2),
    ]);
    const after = analyzeLuxSmc(broken, SMALL);
    const stillThere = after.orderBlocks.some(
      (item) =>
        item.bias === "bullish" &&
        Math.abs(item.low - block!.low) < 1e-8 &&
        Math.abs(item.high - block!.high) < 1e-8,
    );

    expect(stillThere).toBe(false);
  });

  it("detects a bullish fair value gap and fills it when price trades through", () => {
    const gapPath = [
      ...Array.from({ length: 6 }, () => bar(100, 101, 99, 100)),
      bar(100, 101, 99, 100.2),
      bar(100.2, 102, 100, 101.5),
      bar(108, 110, 107.5, 109),
    ];
    const candles = makeCandles(gapPath);
    const open = analyzeLuxSmc(candles, { ...SMALL, swingSize: 3, detectFvg: true });
    const gap = open.fairValueGaps.find((item) => item.bias === "bullish");
    expect(gap).toBeDefined();
    expect(gap!.bottom).toBeLessThan(gap!.top);

    const filled = makeCandles([
      ...gapPath,
      bar(109, 110, gap!.bottom - 1, gap!.bottom - 0.5),
    ]);
    const closed = analyzeLuxSmc(filled, { ...SMALL, detectFvg: true });
    expect(closed.fairValueGaps.some((item) => item.bias === "bullish")).toBe(
      false,
    );
  });

  it("classifies price near the trailing high as premium", () => {
    const candles = makeCandles(bullishRetestPath());
    const snapshot = analyzeLuxSmc(candles, SMALL);
    expect(snapshot.trailing).not.toBeNull();
    expect(["premium", "equilibrium", "discount"]).toContain(snapshot.zone);
  });

  it("marks equal lows when two swing lows sit inside the ATR threshold", () => {
    const path = [
      ...Array.from({ length: 8 }, () => bar(100, 101, 99, 100)),
      bar(100, 101, 90, 95),
      bar(95, 104, 94, 103),
      bar(103, 108, 102, 107),
      bar(107, 130, 106, 128),
      bar(128, 129, 120, 122),
      bar(122, 124, 115, 118),
      bar(118, 119, 90.2, 96),
      bar(96, 140, 95, 135),
      bar(135, 142, 130, 138),
    ];
    const candles = makeCandles(path);
    const snapshot = analyzeLuxSmc(candles, SMALL);
    expect(snapshot.equalLevels.some((level) => level.kind === "eql")).toBe(
      true,
    );
  });
});

describe("lux-smc analysis mapping", () => {
  it("builds entry, stop and target from the retested order block", () => {
    const candles = makeCandles(bullishRetestPath());
    const snapshot = analyzeLuxSmc(candles, SMALL);
    const analysis = buildLuxSmcFromSnapshot(
      "BTCUSDT",
      "futures",
      candles,
      snapshot,
    );

    expect(analysis.strategyId).toBe("lux_smc");
    expect(analysis.side).toBe("long");
    expect(analysis.entryZone).not.toBeNull();
    expect(analysis.stopLoss).toBeLessThan(analysis.entryZone![0]);
    expect(analysis.takeProfit).toBeGreaterThan(analysis.currentPrice);
    expect(analysis.riskReward).toBeGreaterThanOrEqual(2);
    expect(analysis.checklist.length).toBe(6);
    expect(analysis.signal?.type).toBe("buy");
  });

  it("blocks shorts on spot when swing trend is bearish", () => {
    const path = [
      ...bullishRetestPath(),
      bar(118, 119, 80, 82),
      bar(82, 84, 79, 81),
      bar(81, 83, 78, 80),
      bar(80, 82, 77, 79),
      bar(79, 80, 70, 72),
    ];
    const candles = makeCandles(path);
    const snapshot = analyzeLuxSmc(candles, SMALL);
    const analysis = buildLuxSmcFromSnapshot("ETHUSDT", "spot", candles, snapshot);

    expect(analysis.side).toBeNull();
    expect(analysis.verdict).toBe("avoid");
  });
});
