import { createAdaptiveAdapterFactory } from "../backtest/adapters/adaptive.adapter";
import {
  createClassicAdapterFactory,
  type TakeProfitPlan,
} from "../backtest/adapters/classic.adapter";
import { createCharacterFadeAdapterFactory } from "../backtest/adapters/character-fade.adapter";
import { createLuxSmcAdapterFactory } from "../backtest/adapters/lux-smc.adapter";
import {
  DEFAULT_MANAGEMENT,
  PASSIVE_MANAGEMENT,
  buildConfig,
  runEngine,
} from "../backtest/engine";
import {
  daysAgo,
  intervalToMs,
  loadCandleHistory,
  loadFundingHistory,
} from "../backtest/history";
import {
  RESEARCH_UNIVERSE,
  runPortfolio,
  topLiquidSymbols,
} from "../backtest/portfolio";
import { formatPortfolioReport, formatReport } from "../backtest/report-format";
import type { BacktestConfig, StrategyAdapterFactory } from "../backtest/types";
import type { AdaptivePlaybook } from "../services/adaptive/types";
import type { FundingRate, MarketType } from "../types/index";

/**
 * CLI backtest runner.
 *
 * Single symbol:
 *   npm run backtest -- --symbol BTCUSDT --interval 1h --days 730
 *
 * Whole universe (the only way to tell an edge from luck):
 *   npm run backtest -- --top 20 --interval 1h --days 730 --strategy adaptive
 */

type StrategyChoice = "classic" | "adaptive" | "lux_smc" | "character_fade";

interface CliOptions {
  symbols: string[] | null;
  top: number | null;
  universe: boolean;
  playbooks: AdaptivePlaybook[] | null;
  interval: string;
  htfInterval: string;
  days: number;
  marketType: MarketType;
  strategy: StrategyChoice;
  plan: TakeProfitPlan;
  management: "adaptive" | "passive";
  riskPercent: number;
  capital: number;
  segments: number;
  withFunding: boolean;
}

const TAKE_PROFIT_PLANS: TakeProfitPlan[] = [
  "single_2r",
  "scaled_1r_2r",
  "scaled_1r_3r",
];

function parseFlags(argv: string[]): Map<string, string> {
  const flags = new Map<string, string>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;

    if (!token.startsWith("--")) {
      continue;
    }

    const key = token.slice(2);
    const next = argv[i + 1];

    if (next === undefined || next.startsWith("--")) {
      flags.set(key, "true");
      continue;
    }

    flags.set(key, next);
    i += 1;
  }

  return flags;
}

function parseArgs(argv: string[]): CliOptions {
  const flags = parseFlags(argv);
  const plan = (flags.get("plan") ?? "scaled_1r_3r") as TakeProfitPlan;

  if (!TAKE_PROFIT_PLANS.includes(plan)) {
    throw new Error(
      `--plan noto'g'ri: ${plan}. Ruxsat etilgan: ${TAKE_PROFIT_PLANS.join(", ")}`,
    );
  }

  const management = flags.get("management") ?? "adaptive";

  if (management !== "adaptive" && management !== "passive") {
    throw new Error("--management faqat `adaptive` yoki `passive` bo'ladi");
  }

  const strategy = (flags.get("strategy") ?? "adaptive") as StrategyChoice;

  if (
    strategy !== "classic" &&
    strategy !== "adaptive" &&
    strategy !== "lux_smc" &&
    strategy !== "character_fade"
  ) {
    throw new Error(
      "--strategy faqat `classic`, `adaptive`, `lux_smc` yoki `character_fade` bo'ladi",
    );
  }

  const symbolList = flags.get("symbols") ?? flags.get("symbol");
  const top = flags.get("top");
  const playbooks = flags.get("playbooks");
  const allowedPlaybooks: AdaptivePlaybook[] = [
    "trend_pullback",
    "range_fade",
    "squeeze_breakout",
  ];

  const parsedPlaybooks = playbooks
    ? (playbooks.split(",").map((name) => name.trim()) as AdaptivePlaybook[])
    : null;

  parsedPlaybooks?.forEach((name) => {
    if (!allowedPlaybooks.includes(name)) {
      throw new Error(
        `--playbooks noto'g'ri: ${name}. Ruxsat etilgan: ${allowedPlaybooks.join(", ")}`,
      );
    }
  });

  return {
    symbols: symbolList
      ? symbolList.split(",").map((symbol) => symbol.trim().toUpperCase())
      : null,
    top: top ? Number(top) : null,
    universe: flags.get("universe") === "true",
    playbooks: parsedPlaybooks,
    interval: flags.get("interval") ?? "1h",
    htfInterval: flags.get("htf") ?? "4h",
    days: Number(flags.get("days") ?? 365),
    marketType: (flags.get("market") ?? "futures") as MarketType,
    strategy,
    plan,
    management,
    riskPercent: Number(flags.get("risk") ?? 1),
    capital: Number(flags.get("capital") ?? 10_000),
    segments: Number(flags.get("segments") ?? 4),
    withFunding: flags.get("funding") !== "false",
  };
}

function buildAdapterFactory(
  options: CliOptions,
  funding: FundingRate[],
): StrategyAdapterFactory {
  if (options.strategy === "classic") {
    return createClassicAdapterFactory({ takeProfitPlan: options.plan });
  }

  if (options.strategy === "lux_smc") {
    return createLuxSmcAdapterFactory();
  }

  if (options.strategy === "character_fade") {
    return createCharacterFadeAdapterFactory();
  }

  return createAdaptiveAdapterFactory({
    htfBucketMs: intervalToMs(options.htfInterval),
    funding,
    config: options.playbooks ? { enabledPlaybooks: options.playbooks } : undefined,
  });
}

function configFor(options: CliOptions, symbol: string): BacktestConfig {
  return buildConfig({
    symbol,
    interval: options.interval,
    marketType: options.marketType,
    riskPercent: options.riskPercent,
    initialEquity: options.capital,
    segments: options.segments,
    management:
      options.management === "passive" ? PASSIVE_MANAGEMENT : DEFAULT_MANAGEMENT,
  });
}

async function runSingle(options: CliOptions, symbol: string): Promise<void> {
  const to = Date.now();
  const from = daysAgo(options.days, to);

  process.stdout.write(
    `${symbol} ${options.interval} — ${options.days} kunlik tarix yuklanmoqda...\n`,
  );

  const candles = await loadCandleHistory({
    symbol,
    interval: options.interval,
    marketType: options.marketType,
    from,
    to,
    onProgress: (loaded) => {
      process.stdout.write(`\r  ${loaded} sham yuklandi`);
    },
  });

  process.stdout.write(`\r  ${candles.length} sham yuklandi\n`);

  if (candles.length < 300) {
    throw new Error(
      `Yetarli tarix yo'q (${candles.length} sham). --days ni oshiring.`,
    );
  }

  const funding =
    options.marketType === "futures" && options.withFunding
      ? await loadFundingHistory(symbol, { from, to })
      : [];

  process.stdout.write(`  ${funding.length} funding to'lovi yuklandi\n\n`);

  const report = runEngine({
    candles,
    funding,
    config: configFor(options, symbol),
    createAdapter: buildAdapterFactory(options, funding),
  });

  process.stdout.write(`${formatReport(report)}\n`);
}

async function runUniverse(
  options: CliOptions,
  symbols: string[],
): Promise<void> {
  const to = Date.now();
  const from = daysAgo(options.days, to);

  process.stdout.write(
    `${symbols.length} juftlik · ${options.interval} · ${options.days} kun\n`,
  );

  const report = await runPortfolio({
    symbols,
    interval: options.interval,
    marketType: options.marketType,
    from,
    to,
    withFunding: options.withFunding,
    createAdapterFactory: (_symbol, funding) =>
      buildAdapterFactory(options, funding),
    buildSymbolConfig: (symbol) => configFor(options, symbol),
    onSymbolStart: (symbol, position, total) => {
      process.stdout.write(`\r  [${position}/${total}] ${symbol}          `);
    },
  });

  process.stdout.write(`\r${" ".repeat(40)}\r\n`);
  process.stdout.write(`${formatPortfolioReport(report)}\n`);
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (options.universe) {
    await runUniverse(options, RESEARCH_UNIVERSE);
    return;
  }

  if (options.top !== null) {
    const symbols = await topLiquidSymbols(options.top, options.marketType);
    await runUniverse(options, symbols);
    return;
  }

  if (options.symbols && options.symbols.length > 1) {
    await runUniverse(options, options.symbols);
    return;
  }

  await runSingle(options, options.symbols?.[0] ?? "BTCUSDT");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Backtest xatosi: ${message}\n`);
  process.exit(1);
});
