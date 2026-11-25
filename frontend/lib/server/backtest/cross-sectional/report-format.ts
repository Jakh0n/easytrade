import type { EquityMetrics } from "../equity-metrics";
import { num, renderPairs, renderTable } from "../format-table";
import type { CrossSectionalReport } from "./types";

/** Human-readable rendering of a cross-sectional backtest for the CLI. */

function renderMetrics(metrics: EquityMetrics): string {
  return renderPairs([
    [
      "Yakuniy kapital",
      `$${num(metrics.finalEquity, 2)} (${num(metrics.returnPercent, 1)}%)`,
    ],
    ["Yillik daromad (CAGR)", `${num(metrics.cagrPercent, 2)}%`],
    ["Yillik volatillik", `${num(metrics.annualVolatilityPercent, 2)}%`],
    ["Sharpe", num(metrics.sharpe, 2)],
    ["Sortino", num(metrics.sortino, 2)],
    ["Maksimal drawdown", `${num(metrics.maxDrawdownPercent, 2)}%`],
    ["Eng uzun drawdown", `${num(metrics.maxDrawdownDays, 0)} kun`],
    ["Calmar", num(metrics.calmar, 2)],
    [
      "Eng yaxshi / yomon bar",
      `${num(metrics.bestBarPercent, 2)}% / ${num(metrics.worstBarPercent, 2)}%`,
    ],
    ["Musbat barlar ulushi", `${num(metrics.positiveBarShare, 1)}%`],
  ]);
}

function renderConfig(report: CrossSectionalReport): string {
  const { config } = report;

  return renderPairs([
    [
      "Lookback / skip",
      `${config.lookbackBars} bar / ${config.skipRecentBars} bar`,
    ],
    ["Volatillik oynasi", `${config.volatilityBars} bar`],
    ["Har legda pozitsiya", String(config.positionsPerLeg)],
    ["Rebalans", `har ${config.rebalanceEveryBars} bar`],
    ["Gross leverage", `${num(config.grossLeverage, 2)}x`],
    ["Hajmlash", config.weighting === "inverse_vol" ? "1/volatillik" : "teng"],
    ["Ekspozitsiya", config.exposure],
    ["Risk bo'yicha tuzatilgan ball", config.riskAdjusted ? "ha" : "yo'q"],
  ]);
}

function renderCosts(report: CrossSectionalReport): string {
  const totalCost = report.totalFees + report.totalFunding;
  const grossProfit =
    report.metrics.finalEquity - report.metrics.initialEquity + totalCost;

  return renderPairs([
    ["Rebalanslar", `${report.rebalances} (bo'sh: ${report.rebalancesSkipped})`],
    ["Jami aylanma", `$${num(report.totalTurnover, 0)}`],
    ["Komissiya + slippage", `$${num(report.totalFees, 2)}`],
    ["Funding", `$${num(report.totalFunding, 2)}`],
    [
      "Xarajatsiz natija bo'lardi",
      `$${num(report.metrics.initialEquity + grossProfit, 2)}`,
    ],
  ]);
}

function renderLegs(report: CrossSectionalReport): string {
  const rows = report.byLeg.map((leg) => [
    leg.leg === "long" ? "Long leg" : "Short leg",
    num(leg.grossPnl, 2),
    num(leg.funding, 2),
    num(leg.netPnl, 2),
  ]);

  return [
    "LEG BO'YICHA (neytrallik tekshiruvi)",
    renderTable(["", "Gross $", "Funding $", "Net $"], rows),
  ].join("\n");
}

function renderSymbols(report: CrossSectionalReport): string {
  const rows = report.bySymbol
    .filter((item) => item.barsHeldLong + item.barsHeldShort > 0)
    .map((item) => [
      item.symbol,
      num(item.netPnl, 2),
      num(item.funding, 2),
      String(item.barsHeldLong),
      String(item.barsHeldShort),
    ]);

  if (rows.length === 0) {
    return "JUFTLIK BO'YICHA: pozitsiya ochilmadi";
  }

  return [
    "JUFTLIK BO'YICHA",
    renderTable(["", "Net $", "Funding $", "Long bar", "Short bar"], rows),
  ].join("\n");
}

function renderSegments(report: CrossSectionalReport): string {
  if (report.bySegment.length === 0) {
    return "";
  }

  const rows = report.bySegment.map((segment) => [
    `${segment.index}: ${segment.from.slice(0, 10)} → ${segment.to.slice(0, 10)}`,
    `${num(segment.metrics.returnPercent, 2)}%`,
    num(segment.metrics.sharpe, 2),
    `${num(segment.metrics.maxDrawdownPercent, 1)}%`,
  ]);

  return [
    "VAQT BO'LAKLARI (barqarorlik tekshiruvi)",
    renderTable(["", "Daromad", "Sharpe", "Max DD"], rows),
  ].join("\n");
}

/** Monthly returns, laid out as one row per year. */
function renderMonthly(report: CrossSectionalReport): string {
  if (report.monthly.length === 0) {
    return "";
  }

  const byYear = new Map<string, Map<number, number>>();

  for (const item of report.monthly) {
    const [year, month] = item.month.split("-");
    const bucket = byYear.get(year!) ?? new Map<number, number>();
    bucket.set(Number(month), item.returnPercent);
    byYear.set(year!, bucket);
  }

  const months = Array.from({ length: 12 }, (_unused, index) => index + 1);
  const rows = Array.from(byYear.entries()).map(([year, values]) => [
    year,
    ...months.map((month) => {
      const value = values.get(month);
      return value === undefined ? "·" : num(value, 1);
    }),
  ]);

  return [
    "OYLIK DAROMAD (%)",
    renderTable(
      ["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
      rows,
    ),
  ].join("\n");
}

export function formatCrossSectionalReport(
  report: CrossSectionalReport,
): string {
  const sections = [
    `CROSS-SECTIONAL MOMENTUM · ${report.interval} · ${report.marketType}`,
    `Davr: ${report.from.slice(0, 10)} → ${report.to.slice(0, 10)}  (${report.bars} bar)`,
    `Juftliklar: ${report.symbols.length}`,
    "",
    "SOZLAMALAR",
    renderConfig(report),
    "",
    "NATIJA",
    renderMetrics(report.metrics),
    "",
    "XARAJATLAR",
    renderCosts(report),
    "",
    renderLegs(report),
    "",
    renderSegments(report),
    "",
    renderMonthly(report),
    "",
    renderSymbols(report),
  ];

  return sections.filter((section) => section !== "").join("\n");
}
