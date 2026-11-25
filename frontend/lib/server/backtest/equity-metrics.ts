/**
 * Equity-curve statistics.
 *
 * Trade-based R metrics describe a strategy that risks a fixed amount per entry.
 * A portfolio that holds several positions and rebalances on a schedule has no
 * such unit — its result is the shape of its equity curve. These are the measures
 * that judge that shape: return per unit of volatility, per unit of drawdown, and
 * how long it stayed underwater.
 */

const MS_PER_DAY = 86_400_000;
const MS_PER_YEAR = 365 * MS_PER_DAY;

export interface EquityPoint {
  time: number;
  equity: number;
}

export interface EquityMetrics {
  initialEquity: number;
  finalEquity: number;
  returnPercent: number;
  cagrPercent: number;
  annualVolatilityPercent: number;
  /** Annualised return over annualised volatility, risk-free rate taken as zero. */
  sharpe: number;
  /** Sharpe with only downside deviation in the denominator. */
  sortino: number;
  maxDrawdownPercent: number;
  /** Longest stretch between a peak and its recovery, in days. */
  maxDrawdownDays: number;
  /** Annual return over max drawdown — return per unit of pain. */
  calmar: number;
  bestBarPercent: number;
  worstBarPercent: number;
  positiveBarShare: number;
  bars: number;
}

export interface MonthlyReturn {
  month: string;
  returnPercent: number;
}

function emptyMetrics(initialEquity: number): EquityMetrics {
  return {
    initialEquity,
    finalEquity: initialEquity,
    returnPercent: 0,
    cagrPercent: 0,
    annualVolatilityPercent: 0,
    sharpe: 0,
    sortino: 0,
    maxDrawdownPercent: 0,
    maxDrawdownDays: 0,
    calmar: 0,
    bestBarPercent: 0,
    worstBarPercent: 0,
    positiveBarShare: 0,
    bars: 0,
  };
}

function standardDeviation(values: number[]): number {
  if (values.length < 2) {
    return 0;
  }

  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance =
    values.reduce((total, value) => total + (value - mean) ** 2, 0) /
    (values.length - 1);

  return Math.sqrt(variance);
}

/**
 * Downside deviation measured against zero rather than the mean: what matters is
 * how badly it loses, not how far the losses sit from the average outcome.
 */
function downsideDeviation(values: number[]): number {
  const losses = values.filter((value) => value < 0);

  if (losses.length === 0) {
    return 0;
  }

  const sumSquares = losses.reduce((total, value) => total + value ** 2, 0);
  return Math.sqrt(sumSquares / values.length);
}

/**
 * Risk-adjusted ratio with the degenerate case handled honestly. A curve with no
 * downside has an undefined Sortino, not a bad one — collapsing it to zero would
 * make the best possible result read as the worst.
 */
function riskRatio(numerator: number, denominator: number): number {
  if (denominator > 0) {
    return numerator / denominator;
  }

  if (numerator === 0) {
    return 0;
  }

  return numerator > 0 ? Infinity : -Infinity;
}

function barReturns(curve: EquityPoint[]): number[] {
  const returns: number[] = [];

  for (let index = 1; index < curve.length; index++) {
    const previous = curve[index - 1]!.equity;

    if (previous <= 0) {
      returns.push(0);
      continue;
    }

    returns.push(curve[index]!.equity / previous - 1);
  }

  return returns;
}

interface DrawdownResult {
  maxPercent: number;
  longestDays: number;
}

function drawdown(curve: EquityPoint[]): DrawdownResult {
  let peak = curve[0]!.equity;
  let peakTime = curve[0]!.time;
  let maxPercent = 0;
  let longestMs = 0;

  for (const point of curve) {
    if (point.equity >= peak) {
      longestMs = Math.max(longestMs, point.time - peakTime);
      peak = point.equity;
      peakTime = point.time;
      continue;
    }

    if (peak > 0) {
      maxPercent = Math.max(maxPercent, ((peak - point.equity) / peak) * 100);
    }
  }

  const last = curve[curve.length - 1]!;

  if (last.equity < peak) {
    longestMs = Math.max(longestMs, last.time - peakTime);
  }

  return { maxPercent, longestDays: longestMs / MS_PER_DAY };
}

/** Bars in a year for the given bar length, used to annualise. */
function barsPerYear(curve: EquityPoint[], barMs: number): number {
  if (barMs > 0) {
    return MS_PER_YEAR / barMs;
  }

  const span = curve[curve.length - 1]!.time - curve[0]!.time;
  return span > 0 ? ((curve.length - 1) * MS_PER_YEAR) / span : 0;
}

export function computeEquityMetrics(
  curve: EquityPoint[],
  barMs: number,
): EquityMetrics {
  if (curve.length === 0) {
    return emptyMetrics(0);
  }

  const initialEquity = curve[0]!.equity;

  if (curve.length < 2) {
    return emptyMetrics(initialEquity);
  }

  const finalEquity = curve[curve.length - 1]!.equity;
  const returns = barReturns(curve);
  const periodsPerYear = barsPerYear(curve, barMs);
  const years =
    (curve[curve.length - 1]!.time - curve[0]!.time) / MS_PER_YEAR || 0;

  const meanReturn =
    returns.reduce((total, value) => total + value, 0) / returns.length;
  const volatility = standardDeviation(returns);
  const downside = downsideDeviation(returns);
  const annualReturn = meanReturn * periodsPerYear;
  const annualVolatility = volatility * Math.sqrt(periodsPerYear);
  const { maxPercent, longestDays } = drawdown(curve);

  const cagrPercent =
    years > 0 && initialEquity > 0 && finalEquity > 0
      ? ((finalEquity / initialEquity) ** (1 / years) - 1) * 100
      : 0;

  return {
    initialEquity,
    finalEquity,
    returnPercent:
      initialEquity > 0 ? ((finalEquity - initialEquity) / initialEquity) * 100 : 0,
    cagrPercent,
    annualVolatilityPercent: annualVolatility * 100,
    sharpe: riskRatio(annualReturn, annualVolatility),
    sortino: riskRatio(annualReturn, downside * Math.sqrt(periodsPerYear)),
    maxDrawdownPercent: maxPercent,
    maxDrawdownDays: longestDays,
    calmar: riskRatio(cagrPercent, maxPercent),
    bestBarPercent: Math.max(...returns) * 100,
    worstBarPercent: Math.min(...returns) * 100,
    positiveBarShare:
      (returns.filter((value) => value > 0).length / returns.length) * 100,
    bars: curve.length,
  };
}

/**
 * Calendar-month returns, taken from the last equity value of each month. A
 * strategy that only works in three months of a three-year run is visible here
 * and invisible in any aggregate number.
 */
export function monthlyReturns(curve: EquityPoint[]): MonthlyReturn[] {
  if (curve.length < 2) {
    return [];
  }

  const closesByMonth = new Map<string, number>();
  const order: string[] = [];

  for (const point of curve) {
    const month = new Date(point.time).toISOString().slice(0, 7);

    if (!closesByMonth.has(month)) {
      order.push(month);
    }

    closesByMonth.set(month, point.equity);
  }

  let previous = curve[0]!.equity;

  return order.map((month) => {
    const close = closesByMonth.get(month)!;
    const returnPercent = previous > 0 ? (close / previous - 1) * 100 : 0;
    previous = close;

    return { month, returnPercent };
  });
}
