"use client";

import { BatteryChargingIcon, HeartbeatIcon, MoonIcon, WaveformIcon } from "@phosphor-icons/react/dist/ssr";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";

import { ChartFallback } from "@/components/product/chart-fallback";
import { KpiCard } from "@/components/product/kpi-card";
import { PeriodFilter } from "@/components/product/period-filter";
import { Segmented } from "@/components/product/segmented";
import { usePeriodQuery } from "@/components/product/use-period-query";
import { DEFAULT_PRESETS } from "@/lib/period-presets";
import type { RecoveryView } from "@/modules/recovery/application/get-recovery-view";
import { hrvPosition, latestValue, periodSummary, RECOVERY_METRICS, trendSeries, type LatestValue, type RecoveryMetric } from "@/modules/recovery/domain/recovery";
import { formatDifference, formatMetric, METRIC_LABELS } from "@/modules/recovery/ui/recovery-format";
import { RecoveryTable } from "@/modules/recovery/ui/recovery-table";
import { inRange } from "@/modules/training/domain/training";
import { formatDay } from "@/modules/training/ui/training-format";

const RecoveryChart = dynamic(() => import("@/modules/recovery/ui/recovery-chart").then((m) => m.RecoveryChart), { loading: () => <ChartFallback height={290} /> });

// Recuperação numa tela só (spec 147): o período de cima vale para tudo. Os cards trazem a média dele contra a do período
// anterior de mesmo tamanho; embaixo, uma tendência por vez e os dias em tabela. Números do relógio, sem diagnóstico: os
// cards são neutros.

const POSITION = { below: "abaixo da", within: "na", above: "acima da" } as const;

function averageText(metric: RecoveryMetric, days: number) {
  const unit = metric === "sleepSeconds" ? "noite" : "dia";
  return `${metric === "wakeBattery" ? "ao acordar, " : ""}média de ${days} ${unit}${days === 1 ? "" : "s"}`;
}

function comparison(metric: RecoveryMetric, average: number, previous: number) {
  const difference = formatDifference(metric, average, previous);
  return difference ? `${difference} sobre o período anterior` : "igual ao período anterior";
}

/** O último dia; na HRV, onde a média dos últimos sete dias está na faixa normal, que uma noite só não diz. */
function lastDay(metric: RecoveryMetric, { day, value, average }: LatestValue) {
  const position = metric === "hrvMs" ? hrvPosition(average, day) : null;
  if (position) return `últimos 7 dias ${POSITION[position]} sua faixa (${day.hrvLowMs} a ${day.hrvHighMs})`;
  const score = metric === "sleepSeconds" && day.sleepScore !== null ? `, nota ${day.sleepScore}` : "";
  return `último: ${formatMetric(metric, value)} em ${formatDay(day.date)}${score}`;
}

export function RecoveryWorkspace({ view }: { view: RecoveryView }) {
  const { range, setRange } = usePeriodQuery(view.covered);
  const [metric, setMetric] = useState<RecoveryMetric>("sleepSeconds");
  const { from, to } = range;
  const days = useMemo(() => view.days.filter((day) => inRange(day.date, { from, to })), [view.days, from, to]);
  const icon = { "aria-hidden": true, size: 18, weight: "duotone" } as const;
  const cards = [
    { metric: "sleepSeconds", label: "Sono", icon: <MoonIcon {...icon} /> },
    { metric: "hrvMs", label: "HRV", icon: <WaveformIcon {...icon} /> },
    { metric: "restingHeartRate", label: "FC em repouso", icon: <HeartbeatIcon {...icon} /> },
    { metric: "wakeBattery", label: "Body Battery", icon: <BatteryChargingIcon {...icon} /> },
  ] as const;

  return (
    <>
      <PeriodFilter value={range} onChange={setRange} min={view.covered.from} max={view.covered.to} presets={DEFAULT_PRESETS} testId="recovery-period" />

      <section aria-label="Médias do período" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const summary = periodSummary(view.days, card.metric, range, view.covered);
          const latest = latestValue(view.days, card.metric, range);

          return (
            <KpiCard
              key={card.metric}
              label={card.label}
              icon={card.icon}
              value={summary ? formatMetric(card.metric, summary.average) : "—"}
              detail={summary ? averageText(card.metric, summary.days) : "sem dado no período"}
              footer={
                summary && latest ? (
                  <div className="mt-3 space-y-1 border-t border-border/60 pt-3 text-[length:var(--fs-11)] text-muted-foreground">
                    {summary.previous === null ? null : <p className="text-foreground/85">{comparison(card.metric, summary.average, summary.previous)}</p>}
                    <p>{lastDay(card.metric, latest)}</p>
                  </div>
                ) : null
              }
              testId={`recovery-kpi-${card.metric}`}
              dense
            />
          );
        })}
      </section>

      <section aria-label="Tendência" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-[-0.025em]">Tendência</h2>
          <div className="max-w-full overflow-x-auto">
            <Segmented label="Métrica" options={RECOVERY_METRICS.map((value) => ({ value, label: METRIC_LABELS[value] }))} value={metric} onChange={setMetric} dense />
          </div>
        </div>
        <RecoveryChart points={trendSeries(view.days, metric, range)} metric={metric} />
      </section>

      <RecoveryTable days={days} metric={metric} />
    </>
  );
}
