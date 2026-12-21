"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { CATEGORY_LABELS, type TrainingCategory, type TrainingWeek } from "@/modules/training/domain/training";
import { CATEGORY_COLORS, formatDay, formatDuration, formatInteger, formatKcal, formatSignedKcal } from "@/modules/training/ui/training-format";

// Gráficos da Visão geral de Treinos (spec 144), uma coluna ou um ponto por semana (o rótulo é a segunda-feira).

export type WeekMetric = "kcal" | "seconds" | "sessions";

export const WEEK_METRICS: { key: WeekMetric; label: string }[] = [
  { key: "kcal", label: "Calorias" },
  { key: "seconds", label: "Tempo" },
  { key: "sessions", label: "Treinos" },
];

const axisTick = { fill: "var(--muted-foreground)", fontSize: 10 };
const tooltipBox = "min-w-[180px] rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur";
const grid = <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.55} />;
const SPENT_COLOR = "var(--primary)";
const PLANNED_COLOR = "#e69f00";

const formatMetric = (metric: WeekMetric, value: number) => (metric === "kcal" ? formatKcal(value) : metric === "seconds" ? formatDuration(value) : formatInteger(value));

export function MetricPicker({ value, onChange }: { value: WeekMetric; onChange(value: WeekMetric): void }) {
  return (
    <div className={segmentedRoot({ dense: true })} role="group" aria-label="Medida">
      {WEEK_METRICS.map((metric) => (
        <button key={metric.key} type="button" aria-pressed={value === metric.key} onClick={() => onChange(metric.key)} className={segmentedItem({ dense: true, active: value === metric.key })}>
          {metric.label}
        </button>
      ))}
    </div>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul aria-label="Legenda" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
          <span className="size-2.5 rounded-[3px]" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function Row({ color, label, value }: { color?: string; label: string; value: string }) {
  return (
    <p className="flex items-center justify-between gap-4 text-muted-foreground">
      <span className="flex items-center gap-1.5">
        {color ? <span className="size-2 rounded-full" style={{ background: color }} /> : null}
        {label}
      </span>
      <span className="font-mono text-foreground">{value}</span>
    </p>
  );
}

/** Os treinos de cada semana, empilhados por categoria. */
export function WeeklyTrainingChart({ weeks, categories, metric }: { weeks: TrainingWeek[]; categories: TrainingCategory[]; metric: WeekMetric }) {
  const rows = weeks.map((week) => ({ start: week.start, ...Object.fromEntries(categories.map((category) => [category, week.byCategory[category][metric]])) }));

  return (
    <div data-testid="training-weekly-chart">
      <Legend items={categories.map((category) => ({ label: CATEGORY_LABELS[category], color: CATEGORY_COLORS[category] }))} />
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
          {grid}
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
                        <Row key={category} color={CATEGORY_COLORS[category]} label={CATEGORY_LABELS[category]} value={formatMetric(metric, week.byCategory[category][metric])} />
                      ))}
                    <Row label="Total" value={formatMetric(metric, categories.reduce((total, category) => total + week.byCategory[category][metric], 0))} />
                  </div>
                </div>
              );
            }}
          />
          {categories.map((category) => (
            <Bar key={category} dataKey={category} stackId="week" fill={CATEGORY_COLORS[category]} maxBarSize={34} isAnimationActive={false} />
          ))}
        </BarChart>
      </ChartFrame>
      <table className="sr-only">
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
  );
}

function hourTicks(weeks: TrainingWeek[]) {
  const hours = Math.max(1, Math.ceil(Math.max(0, ...weeks.map((week) => week.seconds)) / 3600));
  const step = Math.max(1, Math.ceil(hours / 4));
  return Array.from({ length: Math.ceil(hours / step) + 1 }, (_, index) => index * step * 3600);
}

/** O gasto médio por dia de cada semana e, com a Dieta, as calorias planejadas nos mesmos dias. */
export function ExpenditureChart({ weeks, showPlanned }: { weeks: TrainingWeek[]; showPlanned: boolean }) {
  const planned = showPlanned && weeks.some((week) => week.plannedKcalPerDay !== null);
  const series = [{ label: "Gasto (Garmin)", color: SPENT_COLOR }, ...(planned ? [{ label: "Dieta (planejado)", color: PLANNED_COLOR }] : [])];

  return (
    <div data-testid="training-expenditure-chart">
      <Legend items={series} />
      <ChartFrame className="h-[260px]">
        <LineChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
          <XAxis axisLine={false} tickLine={false} dataKey="start" tickFormatter={formatDay} tick={axisTick} minTickGap={8} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={axisTick} tickFormatter={formatInteger} domain={[(min: number) => Math.floor((min - 200) / 500) * 500, (max: number) => Math.ceil((max + 200) / 500) * 500]} />
          {grid}
          <Tooltip
            content={({ active, label }) => {
              const week = weeks.find((candidate) => candidate.start === label);
              if (!active || !week || week.totalKcalPerDay === null) return null;
              return (
                <div className={tooltipBox}>
                  <p className="text-[length:var(--fs-11)] font-medium">Semana de {formatDay(week.start)}</p>
                  <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
                    <Row color={SPENT_COLOR} label="Gasto por dia" value={formatKcal(week.totalKcalPerDay)} />
                    <Row label="Dias completos" value={formatInteger(week.completeDays)} />
                    {planned && week.plannedKcalPerDay !== null ? (
                      <>
                        <Row color={PLANNED_COLOR} label="Dieta por dia" value={formatKcal(week.plannedKcalPerDay)} />
                        <Row label="Saldo estimado" value={formatSignedKcal(week.plannedKcalPerDay - week.spentOnPlannedDays!)} />
                      </>
                    ) : null}
                  </div>
                </div>
              );
            }}
          />
          <Line dataKey="totalKcalPerDay" name="Gasto" stroke={SPENT_COLOR} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
          {planned ? <Line dataKey="plannedKcalPerDay" name="Dieta" stroke={PLANNED_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} isAnimationActive={false} /> : null}
        </LineChart>
      </ChartFrame>
      <table className="sr-only">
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
  );
}
