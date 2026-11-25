import { Badge } from "@/components/ui/badge";
import type { CrossSectionalRank } from "@/lib/api";
import { formatPercent } from "@/lib/format";

interface RankingTableProps {
  ranking: CrossSectionalRank[];
}

function RankBadge({ entry }: { entry: CrossSectionalRank }) {
  if (!entry.inBook) {
    return null;
  }

  const isLong = entry.score > 0;

  return (
    <Badge
      variant="outline"
      className={
        isLong
          ? "text-xs text-emerald-600 dark:text-emerald-400"
          : "text-xs text-red-600 dark:text-red-400"
      }
    >
      {isLong ? "LONG" : "SHORT"}
    </Badge>
  );
}

/**
 * The whole ranking, not just the book. Seeing where a symbol sits — and how close
 * it is to entering the book — is what makes the signal interpretable instead of a
 * black box that emits eight tickers.
 */
export function RankingTable({ ranking }: RankingTableProps) {
  if (ranking.length === 0) {
    return null;
  }

  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">
        To&apos;liq reyting ({ranking.length} juftlik)
      </h2>

      <div className="overflow-hidden rounded-xl border border-border/60">
        {ranking.map((entry) => (
          <div
            key={entry.symbol}
            className={`flex items-center gap-3 border-b border-border/50 px-3 py-2 text-sm last:border-b-0 ${
              entry.inBook ? "bg-muted/30" : ""
            }`}
          >
            <span className="w-6 shrink-0 text-xs tabular-nums text-muted-foreground">
              {entry.rank}
            </span>

            <span className="min-w-0 flex-1 truncate font-medium">
              {entry.symbol.replace("USDT", "")}
            </span>

            <RankBadge entry={entry} />

            <span className="w-20 shrink-0 text-right tabular-nums">
              {entry.score.toFixed(2)}
            </span>

            <span className="hidden w-20 shrink-0 text-right tabular-nums text-muted-foreground sm:block">
              {formatPercent(entry.lookbackReturn * 100)}
            </span>

            <span className="hidden w-20 shrink-0 text-right tabular-nums text-muted-foreground sm:block">
              {formatPercent(entry.volatility * 100, 2)}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        Ball — universum medianasiga nisbatan risk bo&apos;yicha tuzatilgan
        momentum. Oxirgi ustunlar: lookback daromadi va kunlik volatillik.
      </p>
    </section>
  );
}
