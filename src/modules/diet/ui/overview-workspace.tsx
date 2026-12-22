"use client";

import { BowlFoodIcon, ScalesIcon, TrendDownIcon, TrendUpIcon } from "@phosphor-icons/react/dist/ssr";
import dynamic from "next/dynamic";
import { useState } from "react";

import { ChartFallback } from "@/components/product/chart-fallback";
import { KpiCard } from "@/components/product/kpi-card";
import { PeriodFilter } from "@/components/product/period-filter";
import { presetRange } from "@/lib/period-presets";
import type { DietOverview } from "@/modules/diet/application/get-diet-view";
import { daysBetween, formatDateShort } from "@/modules/diet/domain/dates";
import { overlapDays, periodAverage } from "@/modules/diet/domain/periods";
import type { ChartWindow } from "@/modules/diet/ui/diet-charts";
import { PhasesSection } from "@/modules/diet/ui/diet-manage";
import { formatKcal, formatKg, formatSignedGrams, formatSignedKg } from "@/modules/diet/ui/diet-format";

const WeightChart = dynamic(() => import("@/modules/diet/ui/diet-charts").then((m) => m.WeightChart), { loading: () => <ChartFallback height={340} /> });
const PeriodsChart = dynamic(() => import("@/modules/diet/ui/diet-charts").then((m) => m.PeriodsChart), { loading: () => <ChartFallback height={500} /> });

// Visão geral da Dieta (spec 137): só gráficos, para olhar o histórico. O período no topo (duas datas, "de" e "até", e
// os atalhos) vale para os cards e para os gráficos: o peso e, por check-in, as calorias em cima do ganho ou da perda.

const PRESETS = [
  { key: "3m", label: "3M", months: 3 },
  { key: "6m", label: "6M", months: 6 },
  { key: "12m", label: "12M", months: 12 },
  { key: "ytd", label: "YTD", months: "ytd" },
  { key: "all", label: "Tudo", months: "all" },
] as const;

export function DietOverviewWorkspace({ view }: { view: DietOverview }) {
  const firstDay = view.steps[0]?.date ?? view.checkIns[0]?.date ?? view.today;
  const [window, setWindow] = useState<ChartWindow>(() => presetRange("all", firstDay, view.today));

  const inside = view.steps.filter((step) => step.date >= window.from && step.date <= window.to);
  const first = inside[0];
  const last = inside.at(-1);
  const delta = first && last && last !== first ? last.weightKg - first.weightKg : null;
  const days = first && last ? daysBetween(first.date, last.date) : 0;
  const rhythm = delta !== null && days > 0 ? (delta * 1000) / days : null;
  const kcal = periodAverage(
    view.plans
      .filter((plan) => plan.kind === "PLAN")
      .map((plan) => ({ average: plan.average, days: overlapDays(plan.startDate, plan.endDate, { start: window.from, last: window.to }) })),
  );

  return (
    <>
      <PeriodFilter value={window} onChange={setWindow} min={firstDay} max={view.today} presets={PRESETS} testId="diet-period" />

      <section aria-label="Resumo do período" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Peso"
          icon={<ScalesIcon aria-hidden="true" size={18} weight="duotone" />}
          value={last ? `${last.approx ? "≈ " : ""}${formatKg(last.weightKg)}` : "—"}
          detail={last ? `check-in de ${formatDateShort(last.date)}` : "sem check-in no período"}
          testId="diet-kpi-weight"
          dense
        />
        <KpiCard
          label="Variação no período"
          icon={delta !== null && delta < 0 ? <TrendDownIcon aria-hidden="true" size={18} weight="duotone" /> : <TrendUpIcon aria-hidden="true" size={18} weight="duotone" />}
          value={delta === null ? "—" : formatSignedKg(delta)}
          detail={first && last && first !== last ? `de ${formatKg(first.weightKg)} em ${formatDateShort(first.date)}` : "precisa de dois check-ins"}
          testId="diet-kpi-delta"
          dense
        />
        <KpiCard
          label="Ritmo médio"
          icon={rhythm !== null && rhythm < 0 ? <TrendDownIcon aria-hidden="true" size={18} weight="duotone" /> : <TrendUpIcon aria-hidden="true" size={18} weight="duotone" />}
          value={rhythm === null ? "—" : formatSignedGrams(rhythm)}
          detail={days > 0 ? `em ${days} dias` : "precisa de dois check-ins"}
          testId="diet-kpi-rhythm"
          dense
        />
        <KpiCard
          label="Calorias por dia"
          icon={<BowlFoodIcon aria-hidden="true" size={18} weight="duotone" />}
          value={kcal.empty ? "—" : formatKcal(kcal.macros.kcal)}
          detail={
            kcal.empty
              ? "macros ainda não preenchidos"
              : `${Math.round(kcal.macros.proteinG)} P · ${Math.round(kcal.macros.carbsG)} C · ${Math.round(kcal.macros.fatG)} G${kcal.complete ? "" : " · parcial"}`
          }
          testId="diet-kpi-kcal"
          dense
        />
      </section>

      <section aria-label="Peso" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
        <h2 className="mb-4 text-base font-semibold tracking-[-0.025em]">Peso ao longo do tempo</h2>
        <WeightChart steps={view.steps} phases={view.phases} plans={view.plans} events={view.events} window={window} />
      </section>

      <section aria-label="Calorias e resultado" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
        <h2 className="mb-4 text-base font-semibold tracking-[-0.025em]">Calorias e resultado de cada check-in</h2>
        <PeriodsChart periods={view.periods} window={window} />
      </section>

      <PhasesSection phases={view.phases} today={view.today} />
    </>
  );
}
