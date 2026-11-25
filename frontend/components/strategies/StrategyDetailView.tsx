"use client";

import { ArrowLeft, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/common/PageHeader";
import { FqAnalysisCard } from "@/components/strategies/FqAnalysisCard";
import { LuxSmcAnalysisCard } from "@/components/strategies/LuxSmcAnalysisCard";
import { StrategyAnalysisCard } from "@/components/strategies/StrategyAnalysisCard";
import { StrategyCoinList } from "@/components/strategies/StrategyCoinList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStrategyAnalyze } from "@/hooks/useMarket";
import { ApiError, type CustomStrategyId } from "@/lib/api";

const STRATEGY_META: Record<
  CustomStrategyId,
  { name: string; description: string; rules: string[] }
> = {
  ema_smc: {
    name: "EMA + SMC",
    description:
      "4H EMA 200 trend, kunlik likvidlik darajalari, sweep, 5M BOS/CHoCH va FVG/OB kirish.",
    rules: [
      "4H: Narx EMA 200 dan yuqori → faqat BUY, past → faqat SELL",
      "PDH, PDL, EQH, EQL darajalarini belgilash",
      "Likvidlik sweep kutish",
      "5M da BOS yoki CHoCH tasdiqlash",
      "FVG yoki OB da kirish",
      "SL: oxirgi swing high/low",
      "TP: keyingi likvidlik, min R:R 1:2",
    ],
  },
  lux_smc: {
    name: "Smart Money Concepts",
    description:
      "Swing/internal BOS-CHoCH, order block retest BUY/SELL, FVG, EQH/EQL va premium/discount.",
    rules: [
      "1H: swing (50) va internal (5) pivotlardan struktura",
      "Close swing high ustidan → bullish BOS/CHoCH + bullish OB",
      "Close swing low ostidan → bearish BOS/CHoCH + bearish OB",
      "BUY: narx bullish OB zonasiga birinchi marta qaytganda",
      "SELL: narx bearish OB zonasiga birinchi marta qaytganda",
      "Kirish: OB zonasi. SL: OB tashqarisi (mitigatsiya = invalidation)",
      "TP: qarama-qarshi swing ekstremum yoki 2.5R, min R:R 1:2",
      "Long faqat discount/equilibrium, short faqat premium/equilibrium",
    ],
  },
  fq_v3: {
    name: "FQ Strategy v3 (Swing)",
    description:
      "EMA 20/50/200 trend, 4H EMA 200 filtri, pullback yoki breakout kirish, ADX/DI filtrlari va bosqichma-bosqich chiqish.",
    rules: [
      "Trend: narx va EMA 50 EMA 200 dan yuqori (long) / past (short), 4H close EMA 200 bilan mos",
      "Pullback: sham EMA 20 ga tegib, uning ustida (ostida) yashil (qizil) yopiladi, RSI 40–70 (30–60)",
      "Breakout: close oxirgi 20 sham high/low dan o'tadi, hajm o'rtachadan 1.5x katta",
      "Filtr: ADX ≥ 20, DI yo'nalishi mos, narx EMA 20 dan 2 ATR dan uzoq emas",
      "Stop: oxirgi 10 sham swing low/high ± 0.3 ATR (min 0.8 ATR, max 3 ATR — undan katta bo'lsa savdo yo'q)",
      "TP1 = 1R da 50% yopish, TP2 = 2.5R, 1R dan keyin stop BE + 0.1R ga",
      "Har savdoda 1% risk, savdodan keyin 3 sham kutish",
    ],
  },
};

function toApiMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "Xato yuz berdi";
}

interface StrategyDetailViewProps {
  strategyId: CustomStrategyId;
}

export function StrategyDetailView({ strategyId }: StrategyDetailViewProps) {
  const searchParams = useSearchParams();
  const meta = STRATEGY_META[strategyId];

  const [symbol, setSymbol] = useState(
    (searchParams.get("symbol") ?? "BTCUSDT").toUpperCase(),
  );
  const [marketType, setMarketType] = useState<"spot" | "futures">("futures");

  const analyze = useStrategyAnalyze();

  const runAnalyze = useCallback(
    (sym?: string) => {
      const target = (sym ?? symbol).trim().toUpperCase();
      if (!target) return;
      setSymbol(target);
      analyze.mutate(
        { strategyId, symbol: target, marketType },
        { onError: (error) => toast.error(toApiMessage(error)) },
      );
    },
    [analyze, marketType, strategyId, symbol],
  );

  const handleSelectCoin = (sym: string) => {
    runAnalyze(sym);
  };

  if (!meta) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Strategiya topilmadi
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon-sm" render={<Link href="/strategies" aria-label="Strategiyalarga qaytish" />}>
          <ArrowLeft className="size-4" />
        </Button>
        <PageHeader
          title={meta.name}
          description={meta.description}
        />
      </div>

      <section className="rounded-xl border border-border/60 bg-card p-4">
        <h3 className="mb-2 text-sm font-medium">Strategiya qoidalari</h3>
        <ol className="list-inside list-decimal space-y-1 text-sm text-muted-foreground">
          {meta.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </section>

      <section className="flex flex-wrap gap-2">
        <Input
          value={symbol}
          onChange={(e) => setSymbol(e.target.value.toUpperCase())}
          placeholder="BTCUSDT"
          className="max-w-[180px]"
        />
        <Button
          onClick={() => runAnalyze()}
          disabled={analyze.isPending}
        >
          {analyze.isPending ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Search />
          )}
          Tahlil qilish
        </Button>
      </section>

      {analyze.data?.strategyId === "ema_smc" && (
        <StrategyAnalysisCard analysis={analyze.data} />
      )}
      {analyze.data?.strategyId === "lux_smc" && (
        <LuxSmcAnalysisCard analysis={analyze.data} />
      )}
      {analyze.data?.strategyId === "fq_v3" && (
        <FqAnalysisCard analysis={analyze.data} />
      )}

      <StrategyCoinList
        strategyId={strategyId}
        onSelect={handleSelectCoin}
      />
    </div>
  );
}
