"use client";

import dynamic from "next/dynamic";
import { useState, type ComponentProps } from "react";

import { ChartFallback } from "@/components/product/chart-fallback";
import { Segmented } from "@/components/product/segmented";
import type { PortfolioEvolutionChart as EvolutionChart } from "@/modules/portfolio/ui/portfolio-evolution-chart";
import type { ReturnsChart as Returns } from "@/modules/portfolio/ui/returns-chart";

const PortfolioEvolutionChart = dynamic(() => import("@/modules/portfolio/ui/portfolio-evolution-chart").then((m) => m.PortfolioEvolutionChart), { loading: () => <ChartFallback height={380} /> });
const ReturnsChart = dynamic(() => import("@/modules/portfolio/ui/returns-chart").then((m) => m.ReturnsChart), { loading: () => <ChartFallback height={340} /> });

const VIEWS = [
  { value: "wealth", label: "Patrimônio" },
  { value: "returns", label: "Rendimento" },
] as const;

/** O painel de evolução da Visão geral (spec 126): quanto a carteira vale ou quanto ela rendeu. */
export function EvolutionPanel({
  wealth,
  returns,
}: {
  wealth: ComponentProps<typeof EvolutionChart>;
  returns: ComponentProps<typeof Returns>;
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("wealth");

  return (
    <section id="evolucao" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7" aria-labelledby="evolution-title">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 id="evolution-title" className="text-base font-semibold tracking-[-0.025em]">
          {view === "wealth" ? "Evolução do patrimônio" : "Rendimento da carteira"}
        </h2>
        <Segmented label="O que o gráfico mostra" options={VIEWS} value={view} onChange={setView} />
      </div>

      <div className="mt-5">
        {view === "wealth" ? <PortfolioEvolutionChart {...wealth} /> : <ReturnsChart {...returns} />}
      </div>
    </section>
  );
}
