"use client";

import { BowlFoodIcon, ScalesIcon, TrendDownIcon, TrendUpIcon } from "@phosphor-icons/react/dist/ssr";
import dynamic from "next/dynamic";
import { useState } from "react";

import { ChartFallback } from "@/components/product/chart-fallback";
import { KpiCard } from "@/components/product/kpi-card";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { DatePicker } from "@/components/ui/date-picker";
import type { DietOverview } from "@/modules/diet/application/get-diet-view";
import { addDays, daysBetween, formatDateShort, type DateOnly } from "@/modules/diet/domain/dates";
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

/** O mesmo dia, `months` meses antes (no último dia do mês quando ele não existe). */
function monthsBefore(date: DateOnly, months: number): DateOnly {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1 - months;
  const target = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(Number(date.slice(8, 10)), lastDay)).padStart(2, "0")}`;
}

export function DietOverviewWorkspace({ view }: { view: DietOverview }) {
  const firstDay = view.steps[0]?.date ?? view.checkIns[0]?.date ?? view.today;
  const rangeFor = (months: number | "ytd" | "all"): ChartWindow => {
    if (months === "all") return { from: firstDay, to: view.today };
    const from = months === "ytd" ? `${view.today.slice(0, 4)}-01-01` : addDays(monthsBefore(view.today, months), 1);
    return { from: from < firstDay ? firstDay : from, to: view.today };
  };
  const [window, setWindow] = useState<ChartWindow>(() => rangeFor("all"));
  const activePreset = PRESETS.find((preset) => {
    const range = rangeFor(preset.months);
    return range.from === window.from && range.to === window.to;
  })?.key;
  const setFrom = (value: string) => value && setWindow((current) => ({ from: value, to: value > current.to ? value : current.to }));
  const setTo = (value: string) => value && setWindow((current) => ({ from: value < current.from ? value : current.from, to: value }));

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
      <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Período" data-testid="diet-period">
        <div className="w-[8.5rem] max-sm:w-[calc(50%-0.25rem)] max-[22rem]:w-full">
          <DatePicker value={window.from} onChange={setFrom} min={firstDay} max={view.today} aria-label="Período: de" />
        </div>
        <span className="text-xs text-muted-foreground max-sm:hidden">até</span>
        <div className="w-[8.5rem] max-sm:w-[calc(50%-0.25rem)] max-[22rem]:w-full">
          <DatePicker value={window.to} onChange={setTo} min={firstDay} max={view.today} aria-label="Período: até" />
        </div>
        <div className={`${segmentedRoot({ dense: true })} sm:ml-auto`}>
          {PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => setWindow(rangeFor(preset.months))}
              aria-pressed={activePreset === preset.key}
              className={segmentedItem({ dense: true, active: activePreset === preset.key })}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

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
