/** @jest-environment node */
import {
  closeAtEndOfData,
  openPosition,
  processBar,
  type OpenPosition,
  type ProcessBarConfig,
} from "../backtest/position-manager";
import type { CostConfig, ManagementConfig, TakeProfitLeg } from "../backtest/types";
import { makeCandle, type CandleShape } from "./helpers/candles";

const FREE_COSTS: CostConfig = {
  takerFeeRate: 0,
  makerFeeRate: 0,
  slippageBps: 0,
  fallbackFundingRate: 0,
};

const NO_MANAGEMENT: ManagementConfig = {
  breakevenAtR: null,
  trailAfterR: null,
  trailAtrMultiple: 2,
  maxHoldBars: null,
  staleAfterBars: null,
  staleMinR: 0,
};

function longAt(
  stopLoss: number,
  takeProfits: TakeProfitLeg[],
  costs: CostConfig = FREE_COSTS,
): OpenPosition {
  return openPosition({
    side: "long",
    strategyId: "test",
    label: "Test",
    regime: "trend_up",
    openedIndex: 0,
    entryTime: 0,
    referencePrice: 100,
    qty: 10,
    stopLoss,
    takeProfits,
    costs,
  });
}

function config(
  management: Partial<ManagementConfig> = {},
  pessimisticIntrabar = true,
): ProcessBarConfig {
  return {
    management: { ...NO_MANAGEMENT, ...management },
    costs: FREE_COSTS,
    pessimisticIntrabar,
  };
}

function bar(index: number, shape: CandleShape, atr = 1) {
  return { index, candle: makeCandle(shape, index), atr, fundingCharge: 0 };
}

describe("openPosition", () => {
  it("derives risk from the slipped fill, not the reference price", () => {
    const position = longAt(98, [{ price: 104, fraction: 1 }], {
      ...FREE_COSTS,
      slippageBps: 10,
    });

    expect(position.entryPrice).toBeCloseTo(100.1);
    expect(position.riskPerUnit).toBeCloseTo(2.1);
    expect(position.riskAmount).toBeCloseTo(21);
  });

  it("rejects a stop sitting exactly at entry", () => {
    expect(() => longAt(100, [{ price: 104, fraction: 1 }])).toThrow(
      /risk nol/,
    );
  });

  it("discards targets on the wrong side of entry", () => {
    const position = longAt(98, [
      { price: 104, fraction: 0.5 },
      { price: 96, fraction: 0.5 },
    ]);

    expect(position.legs).toHaveLength(1);
    expect(position.legs[0]!.price).toBe(104);
  });

  it("orders scale-outs nearest to entry first", () => {
    const position = longAt(98, [
      { price: 106, fraction: 0.5 },
      { price: 102, fraction: 0.5 },
    ]);

    expect(position.legs.map((leg) => leg.price)).toEqual([102, 106]);
  });
});

describe("processBar exits", () => {
  it("fills a target and closes the position", () => {
    const position = longAt(98, [{ price: 104, fraction: 1 }]);
    const closed = processBar(
      position,
      bar(1, { open: 100, high: 105, low: 99.5, close: 104.5 }),
      config(),
    );

    expect(closed?.exitReason).toBe("target");
    expect(closed?.exitPrice).toBeCloseTo(104);
    expect(closed?.grossPnl).toBeCloseTo(40);
  });

  it("fills a stop at the worse of the stop price and the bar open", () => {
    const position = longAt(98, [{ price: 104, fraction: 1 }]);
    const closed = processBar(
      position,
      bar(1, { open: 95, high: 96, low: 94, close: 95 }),
      config(),
    );

    expect(closed?.exitReason).toBe("stop");
    expect(closed?.exitPrice).toBeCloseTo(95);
    expect(closed?.grossPnl).toBeCloseTo(-50);
  });

  it("assumes the stop filled first when one bar touches both levels", () => {
    const position = longAt(98, [{ price: 104, fraction: 1 }]);
    const closed = processBar(
      position,
      bar(1, { open: 100, high: 105, low: 97, close: 103 }),
      config(),
    );

    expect(closed?.exitReason).toBe("stop");
    expect(closed?.grossPnl).toBeCloseTo(-20);
  });

  it("takes the target first when the pessimistic assumption is disabled", () => {
    const position = longAt(98, [{ price: 104, fraction: 1 }]);
    const closed = processBar(
      position,
      bar(1, { open: 100, high: 105, low: 97, close: 103 }),
      config({}, false),
    );

    expect(closed?.exitReason).toBe("target");
    expect(closed?.grossPnl).toBeCloseTo(40);
  });

  it("keeps the position open after a partial scale-out", () => {
    const position = longAt(98, [
      { price: 102, fraction: 0.5 },
      { price: 106, fraction: 0.5 },
    ]);
    const closed = processBar(
      position,
      bar(1, { open: 100, high: 103, low: 99.5, close: 102.5 }),
      config(),
    );

    expect(closed).toBeNull();
    expect(position.remainingQty).toBeCloseTo(5);
    expect(position.realizedGrossPnl).toBeCloseTo(10);
  });
});

describe("processBar stop management", () => {
  it("protects a scaled-out trade instead of letting it turn into a loss", () => {
    const position = longAt(98, [{ price: 102, fraction: 0.5 }]);
    const settings = config({ breakevenAtR: 1 });

    processBar(
      position,
      bar(1, { open: 100, high: 102.5, low: 99.8, close: 101 }),
      settings,
    );

    expect(position.breakevenDone).toBe(true);
    expect(position.stop).toBeCloseTo(100);

    const closed = processBar(
      position,
      bar(2, { open: 100.5, high: 100.8, low: 97, close: 97.5 }),
      settings,
    );

    expect(closed?.exitReason).toBe("breakeven");
    // Half booked at +2, half exited flat: a clean +0.5R instead of a loss.
    expect(closed?.grossPnl).toBeCloseTo(10);
  });

  it("only ever tightens a trailing stop", () => {
    const position = longAt(98, [{ price: 130, fraction: 1 }]);
    const settings = config({ trailAfterR: 1, trailAtrMultiple: 2 });

    processBar(
      position,
      bar(1, { open: 100, high: 110, low: 100, close: 110 }),
      settings,
    );
    expect(position.trailActive).toBe(true);
    expect(position.stop).toBeCloseTo(108);

    // A weaker bar must not push the stop back down.
    processBar(
      position,
      bar(2, { open: 110, high: 111, low: 108.5, close: 109 }),
      settings,
    );
    expect(position.stop).toBeCloseTo(108);
  });

  it("reports a trailed exit distinctly from an initial stop-out", () => {
    const position = longAt(98, [{ price: 130, fraction: 1 }]);
    const settings = config({ trailAfterR: 1, trailAtrMultiple: 2 });

    processBar(
      position,
      bar(1, { open: 100, high: 110, low: 100, close: 110 }),
      settings,
    );
    const closed = processBar(
      position,
      bar(2, { open: 109, high: 109, low: 105, close: 106 }),
      settings,
    );

    expect(closed?.exitReason).toBe("trail");
    expect(closed?.grossPnl).toBeCloseTo(80);
  });
});

describe("processBar time-based exits", () => {
  it("abandons a trade that never developed", () => {
    const position = longAt(98, [{ price: 104, fraction: 1 }]);
    const settings = config({ staleAfterBars: 3, staleMinR: 0.5 });

    let closed = null;
    for (let index = 1; index <= 3 && closed === null; index++) {
      closed = processBar(
        position,
        bar(index, { open: 100, high: 100.2, low: 99.8, close: 100 }),
        settings,
      );
    }

    expect(closed?.exitReason).toBe("stale");
  });

  it("keeps a developing trade past the stale window", () => {
    const position = longAt(98, [{ price: 110, fraction: 1 }]);
    const settings = config({ staleAfterBars: 2, staleMinR: 0.5 });

    processBar(
      position,
      bar(1, { open: 100, high: 103, low: 100, close: 102 }),
      settings,
    );
    const closed = processBar(
      position,
      bar(2, { open: 102, high: 103, low: 101, close: 102 }),
      settings,
    );

    expect(closed).toBeNull();
  });

  it("closes at market when the hold limit is reached", () => {
    const position = longAt(98, [{ price: 130, fraction: 1 }]);
    const settings = config({ maxHoldBars: 2 });

    processBar(
      position,
      bar(1, { open: 100, high: 101, low: 99.5, close: 100.5 }),
      settings,
    );
    const closed = processBar(
      position,
      bar(2, { open: 100.5, high: 101, low: 100, close: 101 }),
      settings,
    );

    expect(closed?.exitReason).toBe("time");
    expect(closed?.exitPrice).toBeCloseTo(101);
  });
});

describe("processBar accounting", () => {
  it("accumulates funding across bars", () => {
    const position = longAt(98, [{ price: 130, fraction: 1 }]);
    const settings = config();

    processBar(
      position,
      { ...bar(1, { open: 100, high: 101, low: 99.5, close: 100.5 }), fundingCharge: 0.4 },
      settings,
    );
    processBar(
      position,
      { ...bar(2, { open: 100, high: 101, low: 99.5, close: 100.5 }), fundingCharge: 0.6 },
      settings,
    );

    expect(position.funding).toBeCloseTo(1);
  });

  it("charges maker fees on limit targets and taker fees on market stops", () => {
    const costs: CostConfig = {
      takerFeeRate: 0.001,
      makerFeeRate: 0.0001,
      slippageBps: 0,
      fallbackFundingRate: 0,
    };

    const target = longAt(98, [{ price: 104, fraction: 1 }], costs);
    processBar(
      target,
      bar(1, { open: 100, high: 105, low: 99.5, close: 104.5 }),
      { ...config(), costs },
    );

    const stopped = longAt(98, [{ price: 104, fraction: 1 }], costs);
    processBar(
      stopped,
      bar(1, { open: 99, high: 99, low: 97, close: 97.5 }),
      { ...config(), costs },
    );

    // Entry fee is identical; only the exit side differs.
    expect(target.fees).toBeCloseTo(1 + 0.104);
    expect(stopped.fees).toBeCloseTo(1 + 0.98);
  });
});

describe("closeAtEndOfData", () => {
  it("liquidates the remainder at the last close", () => {
    const position = longAt(98, [{ price: 130, fraction: 1 }]);
    const closed = closeAtEndOfData(
      position,
      9,
      makeCandle({ open: 100, high: 106, low: 99, close: 105 }, 9),
      FREE_COSTS,
    );

    expect(closed.exitReason).toBe("end_of_data");
    expect(closed.grossPnl).toBeCloseTo(50);
  });
});
