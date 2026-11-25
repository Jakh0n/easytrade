/** @jest-environment node */
import {
  DEFAULT_COSTS,
  costBufferPerUnit,
  fillPrice,
  fundingForHoldingPeriod,
  fundingPayment,
  fundingSettlementsBetween,
  tradeFee,
} from "../backtest/cost-model";
import type { FundingRate } from "../types/index";

const HOUR_MS = 3_600_000;

describe("fillPrice", () => {
  it("always fills against the trade", () => {
    expect(fillPrice(100, "long", "open", 10)).toBeCloseTo(100.1);
    expect(fillPrice(100, "long", "close", 10)).toBeCloseTo(99.9);
    expect(fillPrice(100, "short", "open", 10)).toBeCloseTo(99.9);
    expect(fillPrice(100, "short", "close", 10)).toBeCloseTo(100.1);
  });

  it("is a no-op without slippage", () => {
    expect(fillPrice(100, "long", "open", 0)).toBe(100);
  });
});

describe("tradeFee", () => {
  it("charges the rate on notional", () => {
    expect(tradeFee(2, 100, 0.0005)).toBeCloseTo(0.1);
  });
});

describe("fundingPayment", () => {
  it("makes longs pay and shorts receive on a positive rate", () => {
    expect(fundingPayment("long", 10_000, 0.0001)).toBeCloseTo(1);
    expect(fundingPayment("short", 10_000, 0.0001)).toBeCloseTo(-1);
  });

  it("flips when the rate is negative", () => {
    expect(fundingPayment("long", 10_000, -0.0001)).toBeCloseTo(-1);
  });
});

describe("fundingSettlementsBetween", () => {
  const settlements: FundingRate[] = [
    { fundingTime: 100, rate: 0.0001 },
    { fundingTime: 200, rate: 0.0002 },
    { fundingTime: 300, rate: 0.0003 },
  ];

  it("excludes the lower bound and includes the upper bound", () => {
    const picked = fundingSettlementsBetween(settlements, 100, 300);

    expect(picked.map((item) => item.fundingTime)).toEqual([200, 300]);
  });
});

describe("fundingForHoldingPeriod", () => {
  it("sums real settlements when history is available", () => {
    const settlements: FundingRate[] = [
      { fundingTime: 5 * HOUR_MS, rate: 0.0001 },
      { fundingTime: 13 * HOUR_MS, rate: 0.0002 },
    ];

    const funding = fundingForHoldingPeriod({
      side: "long",
      notional: 10_000,
      from: 0,
      to: 20 * HOUR_MS,
      settlements,
      costs: DEFAULT_COSTS,
    });

    expect(funding).toBeCloseTo(3);
  });

  it("falls back to a synthetic 8h schedule without history", () => {
    const funding = fundingForHoldingPeriod({
      side: "long",
      notional: 10_000,
      from: 0,
      to: 17 * HOUR_MS,
      settlements: [],
      costs: DEFAULT_COSTS,
    });

    expect(funding).toBeCloseTo(2);
  });

  it("charges nothing for a zero-length hold", () => {
    const funding = fundingForHoldingPeriod({
      side: "long",
      notional: 10_000,
      from: 500,
      to: 500,
      settlements: [],
      costs: DEFAULT_COSTS,
    });

    expect(funding).toBe(0);
  });
});

describe("costBufferPerUnit", () => {
  it("covers a full round trip of fees and slippage", () => {
    const buffer = costBufferPerUnit(100, {
      takerFeeRate: 0.0005,
      makerFeeRate: 0.0002,
      slippageBps: 10,
      fallbackFundingRate: 0,
    });

    expect(buffer).toBeCloseTo(0.1 + 0.2);
  });
});
