"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { LuxSmcAnalysis } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import {
  getEmaSmcScoreColor,
  getEmaSmcVerdictStyles,
} from "@/lib/strategies";
import { cn } from "@/lib/utils";

interface LuxSmcAnalysisCardProps {
  analysis: LuxSmcAnalysis;
}

const ZONE_LABEL: Record<NonNullable<LuxSmcAnalysis["zone"]>, string> = {
  premium: "Premium",
  equilibrium: "Equilibrium",
  discount: "Discount",
};

function structureLabel(
  event: { type: "bos" | "choch"; bias: "bullish" | "bearish" } | null,
): string {
  if (!event) return "—";
  const side = event.bias === "bullish" ? "bullish" : "bearish";
  return `${event.type.toUpperCase()} · ${side}`;
}

export function LuxSmcAnalysisCard({ analysis }: LuxSmcAnalysisCardProps) {
  const styles = getEmaSmcVerdictStyles(analysis.verdict);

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
        {analysis.signal && (
          <Badge
            className={
              analysis.signal.type === "buy"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-red-500/15 text-red-600 dark:text-red-400"
            }
          >
            {analysis.signal.type === "buy" ? "BUY" : "SELL"} ·{" "}
            {analysis.signal.scope}
          </Badge>
        )}
        <Badge
          variant="outline"
          className={cn("tabular-nums", getEmaSmcScoreColor(analysis.score))}
        >
          {analysis.score}/100
        </Badge>
        {analysis.zone && (
          <Badge variant="outline">{ZONE_LABEL[analysis.zone]}</Badge>
        )}
      </div>

      <p className="text-sm text-muted-foreground">{analysis.reason}</p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Narx" value={formatPrice(analysis.currentPrice)} />
        <Stat
          label="Kirish (OB)"
          value={
            analysis.entryZone
              ? `${formatPrice(analysis.entryZone[0])} – ${formatPrice(analysis.entryZone[1])}`
              : "—"
          }
        />
        <Stat
          label="Stop Loss (chiqish)"
          value={analysis.stopLoss ? formatPrice(analysis.stopLoss) : "—"}
        />
        <Stat
          label="Take Profit (chiqish)"
          value={analysis.takeProfit ? formatPrice(analysis.takeProfit) : "—"}
        />
        <Stat label="R:R" value={`1:${analysis.riskReward.toFixed(1)}`} />
        <Stat
          label="Swing struktura"
          value={structureLabel(analysis.swingStructure)}
        />
        <Stat
          label="Internal struktura"
          value={structureLabel(analysis.internalStructure)}
        />
        <Stat
          label="EQH / EQL"
          value={
            analysis.equalHighsLows.eqh || analysis.equalHighsLows.eql
              ? `${analysis.equalHighsLows.eqh ? formatPrice(analysis.equalHighsLows.eqh) : "—"} / ${analysis.equalHighsLows.eql ? formatPrice(analysis.equalHighsLows.eql) : "—"}`
              : "—"
          }
        />
      </div>

      {analysis.orderBlocks.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">Order Blocklar</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {analysis.orderBlocks.map((block) => (
              <li
                key={`${block.scope}-${block.bias}-${block.low}-${block.high}`}
                className="rounded-lg border border-border/50 px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">
                    {block.bias === "bullish" ? "Bullish" : "Bearish"} OB
                  </span>
                  <Badge variant="outline" className="text-xs">
                    {block.scope}
                  </Badge>
                  {block.signalled && (
                    <Badge variant="outline" className="text-xs">
                      retest
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {formatPrice(block.low)} – {formatPrice(block.high)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {analysis.fairValueGaps.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">Fair Value Gaplar</h3>
          <ul className="flex flex-wrap gap-2">
            {analysis.fairValueGaps.map((gap) => (
              <li key={`${gap.bias}-${gap.bottom}-${gap.top}`}>
                <Badge variant="outline" className="font-normal">
                  {gap.bias === "bullish" ? "Bullish" : "Bearish"} FVG{" "}
                  {formatPrice(gap.bottom)}–{formatPrice(gap.top)}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}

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
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/50 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-medium tabular-nums">{value}</p>
    </div>
  );
}
