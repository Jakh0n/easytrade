import type { CrossSectionalPosition } from "@/lib/api";
import {
  formatPercent,
  formatPrice,
  formatQuantity,
  formatUsd,
} from "@/lib/format";

interface PositionListProps {
  title: string;
  side: "long" | "short";
  positions: CrossSectionalPosition[];
}

const SIDE_STYLES = {
  long: {
    heading: "text-emerald-600 dark:text-emerald-400",
    accent: "border-l-emerald-500/60",
  },
  short: {
    heading: "text-red-600 dark:text-red-400",
    accent: "border-l-red-500/60",
  },
} as const;

function PositionRow({
  position,
  accent,
}: {
  position: CrossSectionalPosition;
  accent: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-l-2 border-border/50 px-3 py-2.5 last:border-b-0 ${accent}`}
    >
      <div className="min-w-24 flex-1">
        <p className="font-medium">{position.symbol.replace("USDT", "")}</p>
        <p className="text-xs text-muted-foreground">
          {formatPercent(position.lookbackReturn * 100)} · ball{" "}
          {position.score.toFixed(2)}
        </p>
      </div>

      <div className="text-right text-sm tabular-nums">
        <p className="text-xs text-muted-foreground">Ulush</p>
        <p>{formatPercent(position.allocationPercent)}</p>
      </div>

      <div className="text-right text-sm tabular-nums">
        <p className="text-xs text-muted-foreground">Hajm</p>
        <p>{formatUsd(position.notional)}</p>
      </div>

      <div className="text-right text-sm tabular-nums">
        <p className="text-xs text-muted-foreground">Miqdor</p>
        <p>{formatQuantity(position.quantity)}</p>
      </div>

      <div className="hidden text-right text-sm tabular-nums sm:block">
        <p className="text-xs text-muted-foreground">Narx</p>
        <p>{formatPrice(position.price)}</p>
      </div>
    </div>
  );
}

export function PositionList({ title, side, positions }: PositionListProps) {
  if (positions.length === 0) {
    return null;
  }

  const styles = SIDE_STYLES[side];
  const total = positions.reduce(
    (sum, position) => sum + position.notional,
    0,
  );

  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className={`text-sm font-semibold ${styles.heading}`}>{title}</h2>
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatUsd(total)}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border/60">
        {positions.map((position) => (
          <PositionRow
            key={position.symbol}
            position={position}
            accent={styles.accent}
          />
        ))}
      </div>
    </section>
  );
}
