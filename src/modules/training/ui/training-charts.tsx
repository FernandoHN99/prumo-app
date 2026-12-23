"use client";

import { Bar, BarChart, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { axisTick, chartGrid, ChartLegend, tooltipBox, TooltipRow } from "@/components/product/chart-parts";
import { CATEGORY_LABELS, type TrainingCategory, type TrainingWeek } from "@/modules/training/domain/training";
import { CATEGORY_COLORS, formatDay, formatDuration, formatInteger, formatKcal, formatSignedKcal } from "@/modules/training/ui/training-format";

// Gráficos da Visão geral de Treinos (spec 144), uma coluna ou um ponto por semana (o rótulo é a segunda-feira).

export type WeekMetric = "kcal" | "seconds" | "sessions";

export const WEEK_METRICS: { value: WeekMetric; label: string }[] = [
  { value: "kcal", label: "Calorias" },
  { value: "seconds", label: "Tempo" },
  { value: "sessions", label: "Treinos" },
];

const SPENT_COLOR = "var(--primary)";
// Azul, e não laranja: laranja e menta se confundem no daltonismo (guia de estilos). A linha também é tracejada.
const PLANNED_COLOR = "var(--chart-up)";

const formatMetric = (metric: WeekMetric, value: number) => (metric === "kcal" ? formatKcal(value) : metric === "seconds" ? formatDuration(value) : formatInteger(value));

/** Os treinos de cada semana, empilhados por categoria. */
export function WeeklyTrainingChart({ weeks, categories, metric }: { weeks: TrainingWeek[]; categories: TrainingCategory[]; metric: WeekMetric }) {
  const rows = weeks.map((week) => ({ start: week.start, ...Object.fromEntries(categories.map((category) => [category, week.byCategory[category][metric]])) }));

  return (
    <div data-testid="training-weekly-chart">
      <ChartLegend items={categories.map((category) => ({ label: CATEGORY_LABELS[category], color: CATEGORY_COLORS[category] }))} />
      <ChartFrame className="h-[260px]">
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
          <XAxis axisLine={false} tickLine={false} dataKey="start" tickFormatter={formatDay} tick={axisTick} minTickGap={8} />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={44}
            tick={axisTick}
            allowDecimals={false}
            tickFormatter={(value: number) => (metric === "seconds" ? `${Math.round(value / 3600)}h` : formatInteger(value))}
            // O tempo anda de hora em hora cheia, para os rótulos não se repetirem.
            {...(metric === "seconds" ? { ticks: hourTicks(weeks) } : {})}
          />
          {chartGrid}
          <Tooltip
            cursor={{ fill: "oklch(1 0 0 / 0.04)" }}
            content={({ active, label }) => {
              const week = weeks.find((candidate) => candidate.start === label);
              if (!active || !week) return null;
              return (
                <div className={tooltipBox}>
                  <p className="text-[length:var(--fs-11)] font-medium">Semana de {formatDay(week.start)}</p>
                  <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
                    {categories
                      .filter((category) => week.byCategory[category].sessions > 0)
                      .map((category) => (
                        <TooltipRow key={category} color={CATEGORY_COLORS[category]} label={CATEGORY_LABELS[category]} value={formatMetric(metric, week.byCategory[category][metric])} />
                      ))}
                    <TooltipRow label="Total" value={formatMetric(metric, categories.reduce((total, category) => total + week.byCategory[category][metric], 0))} />
                  </div>
                </div>
              );
            }}
          />
          {categories.map((category, index) => (
            <Bar
              key={category}
              dataKey={category}
              stackId="week"
              fill={CATEGORY_COLORS[category]}
              maxBarSize={34}
              radius={index === categories.length - 1 ? [4, 4, 0, 0] : undefined}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartFrame>
      <div className="sr-only">
        <table>
          <caption>Treinos por semana</caption>
          <thead>
            <tr>
              <th>Semana de</th>
              {categories.map((category) => (
                <th key={category}>{CATEGORY_LABELS[category]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.start}>
                <td>{formatDay(week.start)}</td>
                {categories.map((category) => (
                  <td key={category}>{formatMetric(metric, week.byCategory[category][metric])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function hourTicks(weeks: TrainingWeek[]) {
  const hours = Math.max(1, Math.ceil(Math.max(0, ...weeks.map((week) => week.seconds)) / 3600));
  const step = Math.max(1, Math.ceil(hours / 4));
  return Array.from({ length: Math.ceil(hours / step) + 1 }, (_, index) => index * step * 3600);
}

/** De 500 em 500 kcal (ou múltiplos, quando a faixa é larga), com uma folga nas pontas. */
function kcalTicks(values: number[]) {
  if (values.length === 0) return [0, 500];
  const low = Math.max(0, Math.floor((Math.min(...values) - 200) / 500));
  const high = Math.ceil((Math.max(...values) + 200) / 500);
  const step = Math.max(1, Math.ceil((high - low) / 6));
  return Array.from({ length: Math.ceil((high - low) / step) + 1 }, (_, index) => (low + index * step) * 500);
}

/** O gasto médio por dia de cada semana e, com a Dieta, as calorias planejadas nos mesmos dias. */
export function ExpenditureChart({ weeks, showPlanned }: { weeks: TrainingWeek[]; showPlanned: boolean }) {
  const planned = showPlanned && weeks.some((week) => week.plannedKcalPerDay !== null);
  const ticks = kcalTicks(weeks.flatMap((week) => [week.totalKcalPerDay, planned ? week.plannedKcalPerDay : null]).filter((value) => value !== null));
  const series = [{ label: "Gasto (Garmin)", color: SPENT_COLOR }, ...(planned ? [{ label: "Dieta (planejado)", color: PLANNED_COLOR }] : [])];

  return (
    <div data-testid="training-expenditure-chart">
      <ChartLegend items={series} />
      <ChartFrame className="h-[260px]">
        <LineChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
          <XAxis axisLine={false} tickLine={false} dataKey="start" tickFormatter={formatDay} tick={axisTick} minTickGap={8} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={axisTick} tickFormatter={formatInteger} ticks={ticks} domain={[ticks[0], ticks[ticks.length - 1]]} />
          {chartGrid}
          <Tooltip
            content={({ active, label }) => {
              const week = weeks.find((candidate) => candidate.start === label);
              if (!active || !week || week.totalKcalPerDay === null) return null;
              return (
                <div className={tooltipBox}>
                  <p className="text-[length:var(--fs-11)] font-medium">Semana de {formatDay(week.start)}</p>
                  <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
                    <TooltipRow color={SPENT_COLOR} label="Gasto por dia" value={formatKcal(week.totalKcalPerDay)} />
                    <TooltipRow label="Dias completos" value={formatInteger(week.completeDays)} />
                    {planned && week.plannedKcalPerDay !== null ? (
                      <>
                        <TooltipRow color={PLANNED_COLOR} label="Dieta por dia" value={formatKcal(week.plannedKcalPerDay)} />
                        <TooltipRow label="Saldo estimado" value={formatSignedKcal(week.plannedKcalPerDay - week.spentOnPlannedDays!)} />
                      </>
                    ) : null}
                  </div>
                </div>
              );
            }}
          />
          <Line dataKey="totalKcalPerDay" name="Gasto" stroke={SPENT_COLOR} strokeWidth={2} dot={{ r: 3, fill: SPENT_COLOR }} isAnimationActive={false} />
          {planned ? <Line dataKey="plannedKcalPerDay" name="Dieta" stroke={PLANNED_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3, fill: PLANNED_COLOR, strokeDasharray: "0" }} isAnimationActive={false} /> : null}
        </LineChart>
      </ChartFrame>
      <div className="sr-only">
        <table>
          <caption>Gasto médio por dia em cada semana</caption>
          <thead>
            <tr>
              <th>Semana de</th>
              <th>Gasto por dia</th>
              {planned ? <th>Dieta por dia</th> : null}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.start}>
                <td>{formatDay(week.start)}</td>
                <td>{week.totalKcalPerDay === null ? "sem dado" : formatKcal(week.totalKcalPerDay)}</td>
                {planned ? <td>{week.plannedKcalPerDay === null ? "sem plano" : formatKcal(week.plannedKcalPerDay)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
