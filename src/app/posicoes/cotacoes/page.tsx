import type { Metadata } from "next";

import { AppShell } from "@/components/product/app-shell";
import { requireModulePage } from "@/modules/access/application/module-access";
import { getMonthContext } from "@/modules/portfolio/application/get-month-context";
import { formatMonthCompact } from "@/modules/portfolio/presentation/portfolio-format";
import { getMonthQuotes } from "@/modules/quotes/application/get-month-quotes";
import { getRunHistory } from "@/modules/quotes/application/get-run-history";
import { getRequestQuoteRefreshSummary } from "@/modules/quotes/application/quote-refresh-summary";
import { QuotesWorkspace } from "@/modules/quotes/ui/quotes-workspace";
import { getSelicForMonth } from "@/modules/quotes/application/selic-reference";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cotações",
};

export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  await requireModulePage("INVESTMENTS");
  const { mes } = await searchParams;
  const { months, selected } = await getMonthContext(mes);
  const [month, summary, history, selic] = await Promise.all([
    getMonthQuotes(selected?.referenceDate),
    getRequestQuoteRefreshSummary(),
    selected ? getRunHistory(selected.referenceDate) : Promise.resolve(null),
    getSelicForMonth(selected?.referenceDate),
  ]);

  return (
    <AppShell
      active="positions"
      months={months}
      selectedMonth={selected?.month ?? null}
      context={{ kind: "quotes", label: selected ? `Cotações · ${formatMonthCompact(selected.referenceDate)}` : "Cotações" }}
    >
      <QuotesWorkspace month={month} summary={summary} history={history} selic={selic} />
    </AppShell>
  );
}
