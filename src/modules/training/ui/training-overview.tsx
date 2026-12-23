"use client";

import { BarbellIcon, FireIcon, FootprintsIcon, LightningIcon, ScalesIcon, TimerIcon } from "@phosphor-icons/react/dist/ssr";
import dynamic from "next/dynamic";
import { useState } from "react";

import { ChartFallback } from "@/components/product/chart-fallback";
import { InfoHint } from "@/components/product/info-hint";
import { KpiCard } from "@/components/product/kpi-card";
import { Segmented } from "@/components/product/segmented";
import type { TrainingView } from "@/modules/training/application/get-training-view";
import { CATEGORIES, plannedKcalOn, summarize, weeklySeries, zoneTotals } from "@/modules/training/domain/training";
import { WEEK_METRICS, type WeekMetric } from "@/modules/training/ui/training-charts";
import { HeartZones } from "@/modules/training/ui/heart-zones";
import { TrainingFilters, useTrainingFilters } from "@/modules/training/ui/training-filters";
import { formatDuration, formatInteger, formatKcal, formatOneDecimal, formatSignedKcal } from "@/modules/training/ui/training-format";

const WeeklyTrainingChart = dynamic(() => import("@/modules/training/ui/training-charts").then((m) => m.WeeklyTrainingChart), { loading: () => <ChartFallback height={290} /> });
const ExpenditureChart = dynamic(() => import("@/modules/training/ui/training-charts").then((m) => m.ExpenditureChart), { loading: () => <ChartFallback height={290} /> });

// Visão geral de Treinos (spec 144). O período vale para tudo; a categoria, para os treinos (o gasto do dia é o dia
// inteiro, com treino ou sem). Médias de gasto só com dias completos.

export function TrainingOverview({ view }: { view: TrainingView }) {
  const filters = useTrainingFilters(view);
  const [metric, setMetric] = useState<WeekMetric>("kcal");
  const summary = summarize(view.days, filters.activities, filters.range);
  const weeks = weeklySeries(view.days, filters.activities, filters.range, view.diets ? plannedKcalOn(view.diets) : undefined);
  const categories = CATEGORIES.filter((category) => filters.activities.some((activity) => activity.category === category));

  const zones = zoneTotals(filters.activities);

  const compared = weeks.filter((week) => week.plannedKcalPerDay !== null);
  const comparedDays = compared.reduce((total, week) => total + week.plannedDays, 0);
  // Ponderado pelos dias: uma semana pela metade não pesa como uma inteira.
  const balance = comparedDays ? compared.reduce((total, week) => total + (week.plannedKcalPerDay! - week.spentOnPlannedDays!) * week.plannedDays, 0) / comparedDays : null;
  const icon = { "aria-hidden": true, size: 18, weight: "duotone" } as const;

  return (
    <>
      <TrainingFilters filters={filters} />

      <section aria-label="Resumo do período" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          label="Gasto por dia"
          icon={<FireIcon {...icon} />}
          value={summary.totalKcalPerDay === null ? "—" : formatKcal(summary.totalKcalPerDay)}
          detail={summary.activeKcalPerDay === null ? "sem dia completo no período" : `${formatInteger(summary.activeKcalPerDay)} ativas · ${summary.completeDays} dias`}
          testId="training-kpi-total"
          dense
        />
        <KpiCard
          label="Treinos por semana"
          icon={<BarbellIcon {...icon} />}
          value={formatOneDecimal(summary.sessions / summary.weeks)}
          detail={`${summary.sessions} treinos em ${summary.trainedDays} dias`}
          testId="training-kpi-sessions"
          dense
        />
        <KpiCard
          label="Calorias de treino/sem"
          icon={<LightningIcon {...icon} />}
          value={formatKcal(summary.kcal / summary.weeks)}
          detail={summary.sessions ? `${formatKcal(summary.kcal / summary.sessions)} por treino` : "sem treino no período"}
          testId="training-kpi-kcal"
          dense
        />
        {balance === null ? (
          <KpiCard
            label="Tempo por semana"
            icon={<TimerIcon {...icon} />}
            value={formatDuration(summary.seconds / summary.weeks)}
            detail={summary.sessions ? `${formatDuration(summary.seconds / summary.sessions)} por treino` : "sem treino no período"}
            testId="training-kpi-time"
            dense
          />
        ) : (
          <KpiCard
            label="Dieta − gasto, por dia"
            icon={<ScalesIcon {...icon} />}
            value={formatSignedKcal(balance)}
            detail={`estimativa pelo plano, ${comparedDays} dias`}
            testId="training-kpi-balance"
            dense
          />
        )}
        <div className="min-[360px]:max-xl:col-span-2">
          <KpiCard
            label="Passos por dia"
            icon={<FootprintsIcon {...icon} />}
            value={summary.stepsPerDay === null ? "—" : formatInteger(summary.stepsPerDay)}
            detail="média dos dias completos"
            testId="training-kpi-steps"
            dense
          />
        </div>
      </section>

      <section aria-label="Gasto por dia" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3">
          <h2 className="text-base font-semibold tracking-[-0.025em]">Gasto médio por dia, por semana</h2>
          {summary.ignoredDays ? (
            <div className="flex items-center text-[length:var(--fs-11)] text-muted-foreground" data-testid="training-ignored-days">
              {summary.ignoredDays === 1 ? "1 dia fora das médias" : `${summary.ignoredDays} dias fora das médias`}
              <InfoHint label="Por que há dias fora das médias" hover>
                Nesses dias a Garmin informou um gasto de repouso de mais que o dobro, ou menos que a metade, do seu normal. Parece erro do relógio, então eles não
                entram nas médias de gasto nem na comparação com a dieta. Os treinos desses dias continuam contando.
              </InfoHint>
            </div>
          ) : null}
        </div>
        <ExpenditureChart weeks={weeks} showPlanned={view.diets !== null} />
      </section>

      <section aria-label="Treinos por semana" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-[-0.025em]">Treinos por semana</h2>
          <Segmented label="Medida" options={WEEK_METRICS} value={metric} onChange={setMetric} dense />
        </div>
        <WeeklyTrainingChart weeks={weeks} categories={categories} metric={metric} />
      </section>

      {zones ? (
        <section aria-label="Zonas cardíacas" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
          <h2 className="mb-5 text-base font-semibold tracking-[-0.025em]">Tempo em cada zona cardíaca</h2>
          <HeartZones zones={zones} floors={view.zoneFloors} />
        </section>
      ) : null}
    </>
  );
}
