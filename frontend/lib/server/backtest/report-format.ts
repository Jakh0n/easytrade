import { num, renderPairs, renderTable } from "./format-table";
import type { PortfolioReport } from "./portfolio";
import type {
  BacktestReport,
  MetricsBucket,
  PerformanceMetrics,
} from "./types";

/** Human-readable rendering of a backtest report for the CLI. */

const BUCKET_HEADERS = [
  "",
  "Savdo",
  "Win%",
  "Exp R",
  "Jami R",
  "PF",
  "Max DD R",
  "Ketma-ket zarar",
];

function bucketRow(label: string, metrics: PerformanceMetrics): string[] {
  return [
    label,
    String(metrics.trades),
    num(metrics.winRate, 1),
    num(metrics.expectancyR, 3),
    num(metrics.totalR, 2),
    num(metrics.profitFactor, 2),
    num(metrics.maxDrawdownR, 2),
    String(metrics.maxConsecutiveLosses),
  ];
}

function renderBuckets(title: string, buckets: MetricsBucket[]): string {
  if (buckets.length === 0) {
    return `${title}: savdo yo'q`;
  }

  return [
    title,
    renderTable(
      BUCKET_HEADERS,
      buckets.map((bucket) => bucketRow(bucket.label, bucket.metrics)),
    ),
  ].join("\n");
}

function renderOverall(metrics: PerformanceMetrics): string {
  const rows: Array<[string, string]> = [
    ["Savdolar", String(metrics.trades)],
    ["Win rate", `${num(metrics.winRate, 1)}%`],
    ["Expectancy (savdo boshiga)", `${num(metrics.expectancyR, 3)} R`],
    ["Median R", num(metrics.medianR, 2)],
    [
      "O'rtacha foyda / zarar",
      `${num(metrics.avgWinR, 2)} R / ${num(metrics.avgLossR, 2)} R`,
    ],
    ["Jami natija", `${num(metrics.totalR, 2)} R`],
    ["Xarajatlar olib ketgani", `${num(metrics.costDragR, 2)} R`],
    ["Profit factor", num(metrics.profitFactor, 2)],
    [
      "Maksimal drawdown",
      `${num(metrics.maxDrawdownR, 2)} R (${num(metrics.maxDrawdownPercent, 1)}%)`,
    ],
    ["Eng uzun zarar seriyasi", String(metrics.maxConsecutiveLosses)],
    ["O'rtacha ushlash", `${num(metrics.avgHoldBars, 1)} sham`],
    [
      "Yakuniy kapital",
      `$${num(metrics.finalEquity, 2)} (${num(metrics.returnPercent, 1)}%)`,
    ],
  ];

  return renderPairs(rows);
}

function renderSegments(report: BacktestReport): string {
  if (report.bySegment.length === 0) {
    return "";
  }

  const rows = report.bySegment.map((segment) =>
    bucketRow(
      `${segment.index}: ${segment.from.slice(0, 10)} → ${segment.to.slice(0, 10)}`,
      segment.metrics,
    ),
  );

  return [
    "Vaqt bo'laklari (barqarorlik tekshiruvi)",
    renderTable(BUCKET_HEADERS, rows),
  ].join("\n");
}

function renderExitReasons(report: BacktestReport): string {
  const counts = new Map<string, number>();

  for (const trade of report.trades) {
    counts.set(trade.exitReason, (counts.get(trade.exitReason) ?? 0) + 1);
  }

  if (counts.size === 0) {
    return "";
  }

  const rows = Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1])
    .map(([reason, count]) => [reason, String(count)]);

  return ["Chiqish sabablari", renderTable(["Sabab", "Soni"], rows)].join("\n");
}

export function formatPortfolioReport(report: PortfolioReport): string {
  const { aggregate } = report;
  const winningShare =
    report.symbols.length > 0
      ? (report.symbolsProfitable / report.symbols.length) * 100
      : 0;

  const skipped =
    report.symbolsSkipped.length > 0
      ? `O'tkazib yuborildi: ${report.symbolsSkipped
          .map((item) => `${item.symbol} (${item.reason})`)
          .join(", ")}`
      : "";

  const sections = [
    `PORTFEL · ${report.interval} · ${report.marketType}`,
    `Strategiya: ${report.strategy.label}`,
    `Davr: ${report.from.slice(0, 10)} → ${report.to.slice(0, 10)}`,
    `Juftliklar: ${report.symbols.length}/${report.symbolsRequested} · foydali: ${report.symbolsProfitable} (${num(winningShare, 0)}%)`,
    skipped,
    "",
    "BIRLASHTIRILGAN NATIJA (R bo'yicha)",
    renderOverall(aggregate),
    "",
    renderBuckets("REJIM BO'YICHA", report.byRegime),
    "",
    renderBuckets("PLAYBOOK BO'YICHA", report.byPlaybook),
    "",
    renderBuckets("YO'NALISH BO'YICHA", report.bySide),
    "",
    renderBuckets("JUFTLIK BO'YICHA", report.bySymbol),
  ];

  return sections.filter((section) => section !== "").join("\n");
}

export function formatReport(report: BacktestReport): string {
  const sections = [
    `${report.symbol} · ${report.interval} · ${report.marketType}`,
    `Strategiya: ${report.strategy.label}`,
    `Davr: ${report.from.slice(0, 10)} → ${report.to.slice(0, 10)}  (${report.candlesAnalyzed} sham, ${report.fundingSettlements} funding to'lovi)`,
    "",
    "UMUMIY",
    renderOverall(report.overall),
    "",
    renderBuckets("REJIM BO'YICHA", report.byRegime),
    "",
    renderBuckets("STRATEGIYA BO'YICHA", report.byStrategy),
    "",
    renderBuckets("YO'NALISH BO'YICHA", report.bySide),
    "",
    renderSegments(report),
    "",
    renderExitReasons(report),
  ];

  return sections.filter((section) => section !== "").join("\n");
}
