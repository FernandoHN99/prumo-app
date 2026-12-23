"use client";

import { Area, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { axisTick, chartGrid, ChartLegend, tooltipBox, TooltipRow } from "@/components/product/chart-parts";
import type { RecoveryMetric, TrendPoint } from "@/modules/recovery/domain/recovery";
import { formatMetric, METRIC_LABELS, orDash } from "@/modules/recovery/ui/recovery-format";
import { formatDate, formatDay, formatInteger } from "@/modules/training/ui/training-format";

// A tendência de uma métrica (spec 147): o valor de cada dia, discreto, e a média de sete dias em destaque. Na HRV, a faixa
// normal da pessoa fica ao fundo.

const AVERAGE_COLOR = "var(--primary)";
const DAILY_COLOR = "color-mix(in oklab, var(--muted-foreground) 70%, transparent)";
const BAND_COLOR = "color-mix(in oklab, var(--chart-up) 22%, transparent)";

/** O passo do eixo em cada métrica: horas cheias no sono. */
const STEP: Record<RecoveryMetric, number> = { sleepSeconds: 3600, hrvMs: 5, restingHeartRate: 5, wakeBattery: 10, stress: 10 };

function axisTicks(values: number[], step: number) {
  if (values.length === 0) return [0, step];
  const low = Math.floor(Math.min(...values) / step);
  const high = Math.max(low + 1, Math.ceil(Math.max(...values) / step));
  const every = Math.max(1, Math.ceil((high - low) / 6));
  return Array.from({ length: Math.ceil((high - low) / every) + 1 }, (_, index) => (low + index * every) * step);
}

export function RecoveryChart({ points, metric }: { points: TrendPoint[]; metric: RecoveryMetric }) {
  const ticks = axisTicks(
    points.flatMap((point) => [point.value, ...(point.band ?? [])]).filter((value) => value !== null),
    STEP[metric],
  );
  const banded = points.some((point) => point.band !== null);

  return (
    <div data-testid="recovery-chart">
      <ChartLegend
        items={[
          { label: "Média de 7 dias", color: AVERAGE_COLOR },
          { label: "Cada dia", color: DAILY_COLOR },
          ...(banded ? [{ label: "Sua faixa normal", color: BAND_COLOR }] : []),
        ]}
      />
      <ChartFrame className="h-[260px]">
        <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
          <XAxis axisLine={false} tickLine={false} dataKey="date" tickFormatter={formatDay} tick={axisTick} minTickGap={24} />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={36}
            tick={axisTick}
            ticks={ticks}
            domain={[ticks[0], ticks[ticks.length - 1]]}
            tickFormatter={(value: number) => (metric === "sleepSeconds" ? `${Math.round(value / 3600)}h` : formatInteger(value))}
          />
          {chartGrid}
          <Tooltip
            content={({ active, label }) => {
              const point = points.find((candidate) => candidate.date === label);
              if (!active || !point) return null;
              return (
                <div className={tooltipBox}>
                  <p className="text-[length:var(--fs-11)] font-medium">{formatDate(point.date)}</p>
                  <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
                    <TooltipRow color={DAILY_COLOR} label={METRIC_LABELS[metric]} value={orDash(metric, point.value)} />
                    {point.average === null ? null : <TooltipRow color={AVERAGE_COLOR} label="Média de 7 dias" value={formatMetric(metric, point.average)} />}
                    {point.band ? <TooltipRow color={BAND_COLOR} label="Faixa normal" value={`${point.band[0]} a ${point.band[1]} ms`} /> : null}
                  </div>
                </div>
              );
            }}
          />
          {banded ? <Area dataKey="band" connectNulls stroke="none" fill={BAND_COLOR} fillOpacity={1} isAnimationActive={false} activeDot={false} /> : null}
          <Line dataKey="value" stroke={DAILY_COLOR} strokeWidth={1} dot={{ r: 2, fill: DAILY_COLOR, stroke: "none" }} isAnimationActive={false} />
          <Line dataKey="average" stroke={AVERAGE_COLOR} strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} />
        </ComposedChart>
      </ChartFrame>
      <div className="sr-only">
        <table>
          <caption>{METRIC_LABELS[metric]} por dia</caption>
          <thead>
            <tr>
              <th>Dia</th>
              <th>Valor</th>
              <th>Média de 7 dias</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.date}>
                <td>{formatDate(point.date)}</td>
                <td>{point.value === null ? "sem dado" : formatMetric(metric, point.value)}</td>
                <td>{point.average === null ? "sem dado" : formatMetric(metric, point.average)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
