import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * The measured caveats, shown where the signal is acted on rather than buried in
 * the README. The backtest is positive but not confirmed, and a user sizing a real
 * position deserves to read that at the moment they size it.
 */
export function ResearchWarning() {
  return (
    <Alert className="mb-4">
      <TriangleAlert className="text-amber-600 dark:text-amber-400" />
      <AlertTitle>Bu tadqiqot strategiyasi — tasdiqlanmagan</AlertTitle>
      <AlertDescription>
        5 yillik backtestda har yili musbat natija bergan (CAGR 16.5%, Sharpe
        0.72, max drawdown 23.9%), lekin foydaning katta qismi ikkita juftlikdan
        kelgan va universum bugungi likvidlik bo&apos;yicha tanlangan. Faqat
        kichik kapital bilan forward-test qiling.
      </AlertDescription>
    </Alert>
  );
}
