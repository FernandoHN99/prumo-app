import type { OverviewData } from "@/modules/portfolio/application/get-overview-data";
import { toMonthParam } from "@/modules/portfolio/presentation/reference-month";
import { AllocationExplorer } from "@/modules/portfolio/ui/allocation-explorer";
import { AssetTypeBreakdown } from "@/modules/portfolio/ui/asset-type-breakdown";
import { EmptyPortfolio } from "@/modules/portfolio/ui/empty-portfolio";
import { EvolutionPanel } from "@/modules/portfolio/ui/evolution-panel";
import { OverviewKpis } from "@/modules/portfolio/ui/overview-kpis";
import { TargetSettingsTrigger } from "@/modules/portfolio/ui/target-settings-trigger";
import type { SelicMonthView } from "@/modules/quotes/application/selic-reference";

export function OverviewDashboard({ overview, selic }: { overview: OverviewData | null; selic: SelicMonthView | null }) {
  if (!overview) {
    return <EmptyPortfolio />;
  }

  const monthParam = toMonthParam(overview.referenceDate);

  return (
    <div className="relative mx-auto w-full max-w-[1472px] px-5 py-8 sm:px-7 sm:py-10 xl:px-12 xl:py-12">
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />

      <header className="flex flex-col gap-6 border-b border-border/70 pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">
            Visão geral
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">
            Patrimônio consolidado
          </h1>
        </div>
        <TargetSettingsTrigger month={monthParam} />
      </header>

      <div className="mt-7">
        <OverviewKpis overview={overview} selic={selic} />
      </div>

      <EvolutionPanel
        wealth={{
          history: overview.history,
          selectedMonth: monthParam,
          classLabels: overview.classLabels,
          currencyLabels: overview.currencyLabels,
        }}
        returns={{
          returns: overview.returns,
          periodStart: toMonthParam(overview.periodStart),
          selectedMonth: monthParam,
        }}
      />

      {/* Sempre à vista: evolução e tipo de ativo. O resto depende do recorte
          escolhido nas abas da alocação (spec 078). */}
      <div className="mt-6">
        <AssetTypeBreakdown rows={overview.byType} />
      </div>

      <AllocationExplorer groups={overview.rebalanceGroups} fixedIncomeDuration={overview.fixedIncomeDuration} />
    </div>
  );
}
