import { RESEARCH_UNIVERSE } from "../backtest/portfolio";
import { daysAgo, loadCandleHistory } from "../backtest/history";
import { num, renderTable } from "../backtest/format-table";
import { measureCoinCharacter } from "../services/character";

/**
 * Prints per-coin character: volatility, mean-reversion, chop vs trend.
 *
 *   npm run character-scan -- --days 730
 */

function parseDays(argv: string[]): number {
  const index = argv.indexOf("--days");
  if (index === -1) return 730;
  return Number(argv[index + 1] ?? 730);
}

async function main(): Promise<void> {
  const days = parseDays(process.argv.slice(2));
  const to = Date.now();
  const from = daysAgo(days, to);

  process.stdout.write(`${RESEARCH_UNIVERSE.length} juftlik · 1h · ${days} kun\n`);

  const rows: Array<{
    symbol: string;
    volAnn: number;
    atrPct: number;
    autocorr: number;
    vr: number;
    adx: number;
    chop: number;
    trend: number;
  }> = [];

  for (let index = 0; index < RESEARCH_UNIVERSE.length; index++) {
    const symbol = RESEARCH_UNIVERSE[index]!;
    process.stdout.write(
      `\r  [${index + 1}/${RESEARCH_UNIVERSE.length}] ${symbol}          `,
    );

    const candles = await loadCandleHistory({
      symbol,
      interval: "1h",
      marketType: "futures",
      from,
      to,
    });

    const character = measureCoinCharacter(candles);
    rows.push({
      symbol,
      volAnn: character.volAnn,
      atrPct: character.atrPct,
      autocorr: character.lag1Autocorr,
      vr: character.varianceRatio,
      adx: character.meanAdx,
      chop: character.chopShare,
      trend: character.trendShare,
    });
  }

  rows.sort((left, right) => left.autocorr - right.autocorr);

  process.stdout.write(`\r${" ".repeat(40)}\r\n`);
  process.stdout.write(
    "COIN CHARACTER (1h). Autocorr/VR past → mean-reverting, yuqori vol → keng swing.\n\n",
  );
  process.stdout.write(
    `${renderTable(
      ["", "Vol yil", "ATR%", "Autocorr", "VR", "ADX", "Chop%", "Trend%"],
      rows.map((row) => [
        row.symbol,
        num(row.volAnn * 100, 1),
        num(row.atrPct, 2),
        num(row.autocorr, 3),
        num(row.vr, 3),
        num(row.adx, 1),
        num(row.chop * 100, 1),
        num(row.trend * 100, 1),
      ]),
    )}\n`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Character scan xatosi: ${message}\n`);
  process.exit(1);
});
