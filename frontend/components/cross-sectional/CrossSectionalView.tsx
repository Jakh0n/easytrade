"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { useCrossSectionalBook } from "@/hooks/useCrossSectional";
import { ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { BookControls, type BookSettings } from "./BookControls";
import { BookSummary } from "./BookSummary";
import { PositionList } from "./PositionList";
import { RankingTable } from "./RankingTable";
import { ResearchWarning } from "./ResearchWarning";

const DEFAULT_SETTINGS: BookSettings = {
  capital: 10_000,
  positionsPerLeg: 4,
  exposure: "market_neutral",
  interval: "1d",
};

const SKIP_MESSAGES: Record<string, string> = {
  universe_too_small:
    "Reytinglash uchun yetarli juftlik yo'q — universumni kengaytiring yoki leg kengligini kamaytiring.",
  scores_too_weak:
    "Hozir universumda aniq kuchli va kuchsiz tomon yo'q, shuning uchun pozitsiya ochilmaydi.",
};

export function CrossSectionalView() {
  const [settings, setSettings] = useState<BookSettings>(DEFAULT_SETTINGS);
  const book = useCrossSectionalBook({ ...settings, marketType: "futures" });

  const { longs, shorts } = useMemo(() => {
    const positions = book.data?.positions ?? [];

    return {
      longs: positions.filter((position) => position.side === "long"),
      shorts: positions.filter((position) => position.side === "short"),
    };
  }, [book.data]);

  return (
    <div>
      <PageHeader
        title="Portfel kitobi"
        description="Juftliklarni bir-biriga nisbatan reytinglab, kuchlilarni long, kuchsizlarni short qiladi — bozor yo'nalishiga bog'liq bo'lmaydi"
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={book.isFetching}
            onClick={() => book.refetch()}
          >
            {book.isFetching ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RefreshCw />
            )}
            Yangilash
          </Button>
        }
      />

      <ResearchWarning />

      <BookControls settings={settings} onChange={setSettings} />

      {book.isLoading && (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Universum reytinglanmoqda...
        </div>
      )}

      {book.error && !book.isLoading && (
        <p className="py-6 text-center text-sm text-destructive">
          {book.error instanceof ApiError
            ? book.error.message
            : "Reyting olinmadi"}
        </p>
      )}

      {book.data && !book.isLoading && (
        <>
          <BookSummary book={book.data} />

          {book.data.skipReason && (
            <p className="mb-4 rounded-xl border border-border/60 px-4 py-3 text-sm text-muted-foreground">
              {SKIP_MESSAGES[book.data.skipReason] ??
                "Hozir pozitsiya ochilmaydi."}
            </p>
          )}

          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <PositionList title="LONG" side="long" positions={longs} />
            <PositionList title="SHORT" side="short" positions={shorts} />
          </div>

          <RankingTable ranking={book.data.ranking} />

          <p className="mt-3 text-xs text-muted-foreground">
            {book.data.ranked}/{book.data.universeSize} juftlik reytinglandi
            {book.data.skippedSymbols.length > 0 &&
              ` · tarixi yetmadi: ${book.data.skippedSymbols.join(", ")}`}{" "}
            · yangilandi: {formatDate(book.data.updatedAt)}
          </p>
        </>
      )}
    </div>
  );
}
