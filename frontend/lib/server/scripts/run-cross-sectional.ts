import { DEFAULT_COSTS } from "../backtest/cost-model";
import { runCrossSectional } from "../backtest/cross-sectional/engine";
import { loadUniverseHistory } from "../backtest/cross-sectional/load";
import { formatCrossSectionalReport } from "../backtest/cross-sectional/report-format";
import { daysAgo } from "../backtest/history";
import { RESEARCH_UNIVERSE, topLiquidSymbols } from "../backtest/portfolio";
import {
  requiredHistoryBars,
  resolveCrossSectionalConfig,
  type CrossSectionalConfig,
  type ExposureMode,
  type WeightingScheme,
} from "../services/cross-sectional/index";
import type { MarketType } from "../types/index";

/**
 * Cross-sectional momentum CLI.
 *
 *   npm run backtest:xs -- --interval 1d --days 1095
 *   npm run backtest:xs -- --interval 4h --days 1095 --rebalance 42 --legs 5
 *   npm run backtest:xs -- --exposure long_only        # how much was just beta
 */

interface CliOptions {
  symbols: string[];
  interval: string;
  days: number;
  marketType: MarketType;
  initialEquity: number;
  segments: number;
  withFunding: boolean;
  strategy: Partial<CrossSectionalConfig>;
  top: number | null;
}

const EXPOSURE_MODES: ExposureMode[] = [
  "market_neutral",
  "long_only",
  "short_only",
];

const WEIGHTING_SCHEMES: WeightingScheme[] = ["equal", "inverse_vol"];

function parseFlags(argv: string[]): Map<string, string> {
  const flags = new Map<string, string>();

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;

    if (!token.startsWith("--")) {
      continue;
    }

    const next = argv[index + 1];

    if (next === undefined || next.startsWith("--")) {
      flags.set(token.slice(2), "true");
      continue;
    }

    flags.set(token.slice(2), next);
    index += 1;
  }

  return flags;
}

function numberFlag(
  flags: Map<string, string>,
  key: string,
): number | undefined {
  const raw = flags.get(key);

  if (raw === undefined) {
    return undefined;
  }

  const value = Number(raw);

  if (!Number.isFinite(value)) {
    throw new Error(`--${key} son bo'lishi kerak, berilgani: ${raw}`);
  }

  return value;
}

function parseArgs(argv: string[]): CliOptions {
  const flags = parseFlags(argv);
  const exposure = (flags.get("exposure") ?? "market_neutral") as ExposureMode;

  if (!EXPOSURE_MODES.includes(exposure)) {
    throw new Error(
      `--exposure noto'g'ri: ${exposure}. Ruxsat etilgan: ${EXPOSURE_MODES.join(", ")}`,
    );
  }

  const weighting = (flags.get("weighting") ?? "inverse_vol") as WeightingScheme;

  if (!WEIGHTING_SCHEMES.includes(weighting)) {
    throw new Error(
      `--weighting noto'g'ri: ${weighting}. Ruxsat etilgan: ${WEIGHTING_SCHEMES.join(", ")}`,
    );
  }

  const symbolList = flags.get("symbols");

  const strategy: Partial<CrossSectionalConfig> = {
    exposure,
    weighting,
    lookbackBars: numberFlag(flags, "lookback"),
    skipRecentBars: numberFlag(flags, "skip"),
    volatilityBars: numberFlag(flags, "volbars"),
    positionsPerLeg: numberFlag(flags, "legs"),
    rebalanceEveryBars: numberFlag(flags, "rebalance"),
    grossLeverage: numberFlag(flags, "gross"),
    minAbsScore: numberFlag(flags, "minscore"),
    riskAdjusted: flags.get("riskadjusted") !== "false",
  };

  for (const key of Object.keys(strategy) as Array<
    keyof CrossSectionalConfig
  >) {
    if (strategy[key] === undefined) {
      delete strategy[key];
    }
  }

  return {
    symbols: symbolList
      ? symbolList.split(",").map((symbol) => symbol.trim().toUpperCase())
      : RESEARCH_UNIVERSE,
    interval: flags.get("interval") ?? "1d",
    days: numberFlag(flags, "days") ?? 1095,
    marketType: (flags.get("market") ?? "futures") as MarketType,
    initialEquity: numberFlag(flags, "capital") ?? 10_000,
    segments: numberFlag(flags, "segments") ?? 4,
    withFunding: flags.get("funding") !== "false",
    strategy,
    top: numberFlag(flags, "top") ?? null,
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const strategy = resolveCrossSectionalConfig(options.strategy);
  const symbols =
    options.top !== null
      ? await topLiquidSymbols(options.top, options.marketType)
      : options.symbols;

  const to = Date.now();
  const from = daysAgo(options.days, to);
  const minBars = requiredHistoryBars(strategy) + strategy.rebalanceEveryBars * 4;

  process.stdout.write(
    `${symbols.length} juftlik · ${options.interval} · ${options.days} kun\n`,
  );

  const history = await loadUniverseHistory({
    symbols,
    interval: options.interval,
    marketType: options.marketType,
    from,
    to,
    withFunding: options.withFunding,
    minBars,
    onSymbol: (symbol, position, total) => {
      process.stdout.write(`\r  [${position}/${total}] ${symbol}          `);
    },
  });

  process.stdout.write(`\r${" ".repeat(40)}\r`);

  if (history.skipped.length > 0) {
    process.stdout.write(
      `O'tkazib yuborildi: ${history.skipped
        .map((item) => `${item.symbol} (${item.reason})`)
        .join(", ")}\n`,
    );
  }

  const report = runCrossSectional({
    candlesBySymbol: history.candlesBySymbol,
    fundingBySymbol: history.fundingBySymbol,
    config: {
      interval: options.interval,
      marketType: options.marketType,
      initialEquity: options.initialEquity,
      costs: DEFAULT_COSTS,
      strategy,
      segments: options.segments,
    },
  });

  process.stdout.write(`\n${formatCrossSectionalReport(report)}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Cross-sectional backtest xatosi: ${message}\n`);
  process.exit(1);
});
