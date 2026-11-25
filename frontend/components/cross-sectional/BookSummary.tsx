import type { CrossSectionalBook } from "@/lib/api";
import { formatDate, formatPercent } from "@/lib/format";

interface BookSummaryProps {
  book: CrossSectionalBook;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-medium tabular-nums">{value}</p>
    </div>
  );
}

export function BookSummary({ book }: BookSummaryProps) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-4 rounded-xl border border-border/60 px-4 py-3 sm:grid-cols-4">
      <Stat label="Oxirgi yopilgan bar" value={formatDate(book.asOf)} />
      <Stat
        label="Rebalans"
        value={`har ${book.rebalanceEveryBars} bar`}
      />
      <Stat label="Umumiy hajm" value={formatPercent(book.grossExposure)} />
      <Stat
        label="Sof yo'nalish"
        value={formatPercent(book.netExposure, 2)}
      />
    </div>
  );
}
