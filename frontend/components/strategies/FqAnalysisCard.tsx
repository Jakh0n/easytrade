"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { FqAnalysis } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import {
  getEmaSmcScoreColor,
  getEmaSmcVerdictStyles,
} from "@/lib/strategies";
import { cn } from "@/lib/utils";

interface FqAnalysisCardProps {
  analysis: FqAnalysis;
}

const TREND_LABEL: Record<FqAnalysis["trend"], string> = {
  up: "▲ Yuqori",
  down: "▼ Past",
  neutral: "◆ Neytral",
};

function pct(from: number, to: number): string {
  if (!from || !to) return "";
  const value = ((to - from) / from) * 100;
  return ` (${value >= 0 ? "+" : ""}${value.toFixed(2)}%)`;
}

export function FqAnalysisCard({ analysis }: FqAnalysisCardProps) {
  const styles = getEmaSmcVerdictStyles(analysis.verdict);
  const ind = analysis.indicators;
  const hasLevels = analysis.side !== null && analysis.stopLoss > 0;

  return (
    <section className="space-y-4 rounded-xl border border-border/60 bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{analysis.symbol}</h2>
        <Badge className={styles.badge}>{analysis.verdictLabel}</Badge>
        {analysis.side && (
          <Badge
            variant="outline"
            className={
              analysis.side === "long"
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }
          >
            {analysis.side === "long" ? "LONG" : "SHORT"}
          </Badge>
        )}
        {analysis.setup && (
          <Badge variant="outline">
            {analysis.setup === "breakout" ? "Breakout" : "Pullback"}
            {analysis.signalBarsAgo
              ? ` · ${analysis.signalBarsAgo} sham oldin`
              : ""}
          </Badge>
        )}
        <Badge
          variant="outline"
          className={cn("tabular-nums", getEmaSmcScoreColor(analysis.score))}
        >
          {analysis.score}/100
        </Badge>
        <Badge variant="outline">
          {analysis.timeframe.toUpperCase()} ·{" "}
          {analysis.htfTimeframe.toUpperCase()} filtr
        </Badge>
      </div>

      <p className="text-sm text-muted-foreground">{analysis.reason}</p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Narx" value={formatPrice(analysis.currentPrice)} />
        <Stat label="Trend" value={TREND_LABEL[analysis.trend]} />
        <Stat
          label={`Katta TF (${analysis.htfTimeframe.toUpperCase()})`}
          value={
            analysis.htfBias === "bullish"
              ? "Bullish"
              : analysis.htfBias === "bearish"
                ? "Bearish"
                : "—"
          }
        />
        <Stat
          label="ADX / +DI / −DI"
          value={`${ind.adx.toFixed(1)} / ${ind.diPlus.toFixed(1)} / ${ind.diMinus.toFixed(1)}`}
        />
        <Stat label="RSI" value={ind.rsi.toFixed(1)} />
        <Stat label="EMA 20" value={formatPrice(ind.emaFast)} />
        <Stat label="EMA 50" value={formatPrice(ind.emaMid)} />
        <Stat label="EMA 200" value={formatPrice(ind.emaSlow)} />
      </div>

      {hasLevels && (
        <div>
          <h3 className="mb-2 text-sm font-medium">
            Savdo rejasi{" "}
            <span className="text-xs font-normal text-muted-foreground">
              (signal bo&apos;lsa shu darajalar, risk {analysis.riskPercent}%)
            </span>
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Kirish" value={formatPrice(analysis.entry)} />
            <Stat
              label="Stop Loss"
              value={formatPrice(analysis.stopLoss) + pct(analysis.entry, analysis.stopLoss)}
              tone="loss"
            />
            <Stat
              label="TP1 (1R · 50%)"
              value={formatPrice(analysis.tp1) + pct(analysis.entry, analysis.tp1)}
              tone="profit"
            />
            <Stat
              label={`TP2 (${analysis.riskReward}R)`}
              value={formatPrice(analysis.tp2) + pct(analysis.entry, analysis.tp2)}
              tone="profit"
            />
          </div>
        </div>
      )}

      {analysis.checklist.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">Trading Checklist</h3>
          <ul className="space-y-1.5">
            {analysis.checklist.map((item) => (
              <li key={item.label} className="flex items-start gap-2 text-sm">
                {item.passed ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                ) : (
                  <XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <div>
                  <span
                    className={
                      item.passed ? "font-medium" : "text-muted-foreground"
                    }
                  >
                    {item.label}
                  </span>
                  <span className="ml-1.5 text-xs text-muted-foreground">
                    — {item.detail}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "profit" | "loss";
}) {
  return (
    <div className="rounded-lg border border-border/50 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          "text-sm font-medium tabular-nums",
          tone === "profit" && "text-emerald-600 dark:text-emerald-400",
          tone === "loss" && "text-red-600 dark:text-red-400",
        )}
      >
        {value}
      </p>
    </div>
  );
}
