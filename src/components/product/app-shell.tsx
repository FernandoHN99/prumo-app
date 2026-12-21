import type { ReactNode } from "react";

import { AppFrame } from "@/components/product/app-frame";
import { MonthTimeline } from "@/components/product/month-timeline";
import { PageTrail, type NavContext, type TrailSegment } from "@/components/product/page-trail";
import { QuoteRefreshIndicator } from "@/components/product/quote-refresh-indicator";
import { getSessionAccess } from "@/modules/access/application/module-access";
import { findPage } from "@/modules/access/domain/areas";
import type { PortfolioMonthSummary } from "@/modules/portfolio/application/get-portfolio-months";
import { getRequestQuoteRefreshSummary } from "@/modules/quotes/application/quote-refresh-summary";

/** As telas de Investimentos que usam este topo, mais a Configuração. */
export type ShellPage = "overview" | "positions" | "settings";

type AppShellProps = {
  active: ShellPage;
  /**
   * A faixa de competências só entra quando a tela recebe os meses e o mês
   * escolhido. A Configuração não passa nenhum dos dois: ela não tem seletor
   * de mês, e o mês da prévia vem da URL (`?mes=`).
   */
  months?: PortfolioMonthSummary[];
  selectedMonth?: string | null;
  /** Onde o usuário está dentro de Posições, para o último trecho da trilha (spec 073). */
  context?: NavContext;
  children: ReactNode;
};

export async function AppShell({ active, months, selectedMonth, context, children }: AppShellProps) {
  // Sem Investimentos ligado (spec 121) o topo da Configuração não tem a hora das cotações, que consultaria rotas da área.
  const withQuotes = ((await getSessionAccess())?.access.modules ?? []).includes("INVESTMENTS");
  const quoteRefresh = withQuotes ? await getRequestQuoteRefreshSummary() : null;
  const { area, page } = findPage(active);
  const withMonth = (href: string) => (selectedMonth ? `${href}?mes=${selectedMonth}` : href);

  // Investimentos › Posições › Porquinho; "Posições" volta à lista quando há
  // um último trecho. A Configuração não pertence a uma área.
  const segments: TrailSegment[] = [
    ...(area ? [{ label: area.label }] : []),
    { label: page.label, href: context ? withMonth(page.href) : undefined },
    ...(context ? [{ label: context.label }] : []),
  ];

  return (
    <AppFrame
      page={active}
      header={(menu) => (
        <header className="sticky top-0 z-30 border-b border-border/70 bg-background/88 backdrop-blur-xl">
          {/* O menu entra no celular, no lugar da marca, e no computador a marca
              fica na barra lateral (specs 081 e 110). Abaixo de 360 px a hora das
              cotações sai para a trilha caber; ela segue em Cotações. */}
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            {menu}
            <div className="min-w-0 flex-1">
              <PageTrail segments={segments} kind={context?.kind} />
            </div>
            <div className="flex shrink-0 items-center gap-2 max-[359px]:hidden">
              {/* As cotações do mês saíram daqui e ficam em Posições (spec 048). */}
              {withQuotes ? <QuoteRefreshIndicator summary={quoteRefresh} /> : null}
            </div>
          </div>

          {months && selectedMonth ? (
            <MonthTimeline months={months} selectedMonth={selectedMonth} scoped={context?.kind === "position"} />
          ) : null}
        </header>
      )}
    >
      {children}
    </AppFrame>
  );
}
