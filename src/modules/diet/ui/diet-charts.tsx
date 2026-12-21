"use client";

import { useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceArea, ReferenceLine, Scatter, Tooltip, usePlotArea, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { filterBadge } from "@/components/product/page-controls";
import { cn } from "@/lib/utils";
import type { DietEventView, DietPeriod, DietPhaseView, DietPlanSummary } from "@/modules/diet/application/get-diet-view";
import { dateOnlyToDate, formatDateLong, formatDateShort, type DateOnly } from "@/modules/diet/domain/dates";
import { macroShares } from "@/modules/diet/domain/macros";
import { dietsOfPeriod } from "@/modules/diet/domain/periods";
import type { WeightStep } from "@/modules/diet/domain/weight";
import {
  EVENT_CATEGORY_LABELS,
  formatKcal,
  formatKg,
  formatNumber,
  formatPeriod,
  formatSignedGrams,
  formatSignedKg,
  MACRO_COLORS,
  PHASE_KIND_COLORS,
  PHASE_KIND_LABELS,
} from "@/modules/diet/ui/diet-format";

// Gráficos da Visão geral da Dieta (spec 137), na largura toda e filtrados pelo período do topo: o peso num eixo de
// datas (uma série só, em `primary`, com as camadas) e, por check-in, as calorias divididas nos macros em cima do ganho ou
// da perda por dia, na mesma coluna. Fases e macros usam a paleta Okabe-Ito, sempre com o nome escrito; nada
// depende só de cor. Cada gráfico tem a tabela só para leitores de tela.

export type ChartWindow = { from: DateOnly; to: DateOnly };

const time = (date: DateOnly) => dateOnlyToDate(date).getTime();
const axisTick = { fill: "var(--muted-foreground)", fontSize: 10 };
const tooltipBox = "min-w-[180px] max-w-[260px] rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur";
/** Largura do eixo da esquerda, igual em todos os gráficos. */
const AXIS_WIDTH = 46;
const MARGIN = { top: 18, right: 8, bottom: 0, left: 0 };

function monthTick(value: number) {
  const date = new Date(value);
  return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][date.getUTCMonth()]}/${String(date.getUTCFullYear()).slice(2)}`;
}

/** O primeiro dia de cada mês dentro do período (de dois em dois ou de três em três quando é longo). */
function monthTicks(window: ChartWindow): number[] {
  const ticks: number[] = [];
  let year = Number(window.from.slice(0, 4));
  let month = Number(window.from.slice(5, 7));

  if (window.from.slice(8) !== "01") month += 1;

  for (;;) {
    if (month > 12) {
      month = 1;
      year += 1;
    }
    const date = `${year}-${String(month).padStart(2, "0")}-01`;
    if (date > window.to) break;
    ticks.push(time(date));
    month += 1;
  }

  const step = ticks.length > 16 ? 3 : ticks.length > 8 ? 2 : 1;
  return ticks.filter((_, index) => index % step === 0);
}

function TimeAxis({ window }: { window: ChartWindow }) {
  return (
    <XAxis
      ticks={monthTicks(window)}
      dataKey="t"
      type="number"
      scale="time"
      domain={[time(window.from), time(window.to)]}
      allowDataOverflow
      tickFormatter={monthTick}
      tick={axisTick}
      axisLine={false}
      tickLine={false}
      // No celular, pula meses em vez de encavalar os nomes.
      interval="equidistantPreserveStart"
      minTickGap={8}
    />
  );
}

/** O nome da fase no alto da faixa, só quando cabe nela; nas curtas, o nome fica na legenda. */
function PhaseName({ kind, viewBox }: { kind: DietPhaseView["kind"]; viewBox?: { x?: number; y?: number; width?: number } }) {
  const name = PHASE_KIND_LABELS[kind];
  if (viewBox?.x === undefined || viewBox.y === undefined || (viewBox.width ?? 0) < name.length * 5.8 + 10) return null;
  return (
    <text x={viewBox.x + 5} y={viewBox.y + 13} fill="var(--muted-foreground)" fontSize={10}>
      {name}
    </text>
  );
}

const inWindow = (window: ChartWindow) => (date: DateOnly) => date >= window.from && date <= window.to;

// ---------------------------------------------------------------------------------------------------- peso

type Layer = "phases" | "plans" | "checkIns" | "events";

const LAYERS: { key: Layer; label: string }[] = [
  { key: "phases", label: "Fases" },
  { key: "plans", label: "Trocas de dieta" },
  { key: "checkIns", label: "Check-ins" },
  { key: "events", label: "Eventos" },
];

type WeightPoint = { t: number; date: DateOnly; weight: number; approx: boolean; kind: "weight" };
type EventPoint = { t: number; date: DateOnly; weight: number; kind: "event"; event: DietEventView };

export function WeightChart({
  steps,
  phases,
  plans,
  events,
  window,
}: {
  steps: WeightStep[];
  phases: DietPhaseView[];
  plans: DietPlanSummary[];
  events: DietEventView[];
  window: ChartWindow;
}) {
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ phases: true, plans: false, checkIns: true, events: true });
  const visible = steps.filter((step) => inWindow(window)(step.date));

  if (visible.length === 0) {
    return <p className="py-16 text-center text-sm text-muted-foreground">Sem peso registrado neste período.</p>;
  }

  const points: WeightPoint[] = steps.map((step) => ({ t: time(step.date), date: step.date, weight: step.weightKg, approx: step.approx, kind: "weight" }));
  const weights = visible.map((step) => step.weightKg);
  const low = Math.floor(Math.min(...weights) - 1);
  const high = Math.ceil(Math.max(...weights) + 1);
  const start = time(window.from);
  const end = time(window.to);
  const eventPoints: EventPoint[] = events.filter((event) => inWindow(window)(event.date)).map((event) => ({ t: time(event.date), date: event.date, weight: low + 0.25, kind: "event", event }));
  const planStarts = plans.filter((plan) => plan.kind === "PLAN" && inWindow(window)(plan.startDate));
  const shownPhases = phases.filter((phase) => phase.startDate <= window.to && (phase.endDate === null || phase.endDate >= window.from));

  return (
    <div data-testid="diet-weight-chart">
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Camadas do gráfico">
        {LAYERS.map((layer) => (
          <button
            key={layer.key}
            type="button"
            aria-pressed={layers[layer.key]}
            onClick={() => setLayers((current) => ({ ...current, [layer.key]: !current[layer.key] }))}
            className={filterBadge({ active: layers[layer.key] })}
          >
            {layer.label}
          </button>
        ))}
      </div>

      <ul aria-label="Legenda" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <li className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
          <span className="size-2.5 rounded-[3px] bg-primary" />
          Peso em jejum (vazado = aproximado)
        </li>
        {layers.phases
          ? [...new Set(shownPhases.map((phase) => phase.kind))].map((kind) => (
              <li key={kind} className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
                <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: PHASE_KIND_COLORS[kind], opacity: 0.6 }} />
                {PHASE_KIND_LABELS[kind]}
              </li>
            ))
          : null}
        {layers.events ? (
          <li className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
            <span className="size-2 rotate-45 bg-chart-spent" />
            Evento
          </li>
        ) : null}
      </ul>

      <ChartFrame className="h-[300px] sm:h-[340px]">
        <ComposedChart margin={MARGIN}>
          <TimeAxis window={window} />
          <YAxis dataKey="weight" type="number" domain={[low, high]} tick={axisTick} axisLine={false} tickLine={false} width={AXIS_WIDTH} allowDecimals={false} />
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.55} />

          {layers.phases
            ? shownPhases.map((phase) => {
                const from = Math.max(time(phase.startDate), start);
                const to = Math.min(phase.endDate ? time(phase.endDate) : end, end);
                return (
                  <ReferenceArea
                    key={phase.id}
                    x1={from}
                    x2={to}
                    fill={PHASE_KIND_COLORS[phase.kind]}
                    fillOpacity={0.1}
                    strokeOpacity={0}
                    label={<PhaseName kind={phase.kind} />}
                    ifOverflow="hidden"
                  />
                );
              })
            : null}

          {layers.plans
            ? planStarts.map((plan) => (
                <ReferenceLine
                  key={plan.id}
                  x={time(plan.startDate)}
                  stroke="var(--muted-foreground)"
                  strokeOpacity={0.45}
                  strokeDasharray="2 4"
                  label={{ value: plan.label, position: "top", fill: "var(--muted-foreground)", fontSize: 9 }}
                />
              ))
            : null}

          <Line
            data={points}
            dataKey="weight"
            type="monotone"
            stroke="var(--primary)"
            strokeWidth={2}
            isAnimationActive={false}
            dot={
              layers.checkIns
                ? (props: { cx?: number; cy?: number; payload?: WeightPoint; index?: number }) => (
                    <circle key={props.index} cx={props.cx} cy={props.cy} r={3.5} fill={props.payload?.approx ? "var(--card)" : "var(--primary)"} stroke="var(--primary)" strokeWidth={1.5} />
                  )
                : false
            }
            activeDot={{ r: 5 }}
          />

          {layers.events ? (
            <Scatter
              data={eventPoints}
              dataKey="weight"
              isAnimationActive={false}
              shape={(props: { cx?: number; cy?: number }) => (
                <rect x={(props.cx ?? 0) - 4} y={(props.cy ?? 0) - 4} width={8} height={8} transform={`rotate(45 ${props.cx} ${props.cy})`} fill="var(--chart-spent)" />
              )}
            />
          ) : null}

          <Tooltip
            cursor={{ stroke: "var(--border)" }}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as WeightPoint | EventPoint | undefined;
              if (!active || !point) return null;

              if (point.kind === "event") {
                return (
                  <div className={tooltipBox}>
                    <p className="text-[length:var(--fs-11)] font-medium">
                      {formatDateLong(point.date)} · {EVENT_CATEGORY_LABELS[point.event.category]}
                    </p>
                    <p className="mt-1 text-[length:var(--fs-11)] text-muted-foreground">{point.event.description}</p>
                  </div>
                );
              }

              const step = steps.find((candidate) => candidate.date === point.date);
              return (
                <div className={tooltipBox}>
                  <p className="text-[length:var(--fs-11)] font-medium">{formatDateLong(point.date)}</p>
                  <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
                    <p className="flex justify-between gap-4 text-muted-foreground">
                      Peso <span className="font-mono text-foreground">{point.approx ? "≈ " : ""}{formatKg(point.weight)}</span>
                    </p>
                    {step?.deltaKg != null ? (
                      <p className="flex justify-between gap-4 text-muted-foreground">
                        Desde o anterior <span className="font-mono text-foreground">{formatSignedKg(step.deltaKg)}</span>
                      </p>
                    ) : null}
                    {step?.gramsPerDay != null ? (
                      <p className="flex justify-between gap-4 text-muted-foreground">
                        Por dia <span className="font-mono text-foreground">{formatSignedGrams(step.gramsPerDay)}</span>
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            }}
          />
        </ComposedChart>
      </ChartFrame>

      <div className="sr-only">
        <table>
          <caption>Peso em jejum por check-in no período</caption>
          <tbody>
            {visible.map((step) => (
              <tr key={step.date}>
                <td>{formatDateShort(step.date)}</td>
                <td>{step.approx ? "aproximadamente " : ""}{formatKg(step.weightKg)}</td>
                <td>{step.deltaKg === null ? "" : formatSignedKg(step.deltaKg)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------- calorias e resultado

const MACRO_SERIES = [
  ["protein", "Proteína"],
  ["carbs", "Carboidrato"],
  ["fat", "Gordura"],
] as const;

type PeriodRow = { label: string; period: DietPeriod; kcal: number | null; protein: number; carbs: number; fat: number; rate: number | null };

function toRow(period: DietPeriod): PeriodRow {
  const { average } = period;
  const shares = average.empty ? null : macroShares(average.macros);
  const part = (share: number) => (average.macros.kcal * share) / 100;
  return {
    label: `#${period.number}`,
    period,
    kcal: average.empty ? null : average.macros.kcal,
    protein: shares ? part(shares.protein) : 0,
    carbs: shares ? part(shares.carbs) : 0,
    fat: shares ? part(shares.fat) : 0,
    rate: period.weight?.gramsPerDay != null ? Math.round(period.weight.gramsPerDay) : null,
  };
}

/** Menor largura por barra em que "2.716" e "2,7k" cabem em cima dela sem encostar na vizinha. */
const LABEL_WIDTHS = { full: 32, short: 24 };
const shortKcal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A caloria em cima da barra: inteira se couber, senão em milhares; sem espaço (celular com muitos check-ins), no toque. */
function KcalLabel({ x, y, width, value, count }: { x?: number | string; y?: number | string; width?: number | string; value?: unknown; count: number }) {
  const plot = usePlotArea();
  const room = plot ? plot.width / count : 0;
  if (room < LABEL_WIDTHS.short || typeof value !== "number") return null;
  return (
    <text x={Number(x) + Number(width) / 2} y={Number(y) - 5} textAnchor="middle" fill="var(--muted-foreground)" fontSize={9}>
      {room >= LABEL_WIDTHS.full ? formatNumber(value) : `${shortKcal.format(value / 1000)}k`}
    </text>
  );
}

/** Trechos seguidos de check-ins na mesma fase, para as faixas do fundo. */
function phaseRuns(rows: PeriodRow[]) {
  const runs: { kind: DietPhaseView["kind"]; from: string; to: string; count: number }[] = [];
  let previous: DietPhaseView["kind"] | null = null;

  for (const { label, period } of rows) {
    const kind = period.phase?.kind ?? null;
    if (kind && kind === previous) {
      runs[runs.length - 1].to = label;
      runs[runs.length - 1].count += 1;
    } else if (kind) {
      runs.push({ kind, from: label, to: label, count: 1 });
    }
    previous = kind;
  }

  return runs;
}

function phaseAreas(rows: PeriodRow[], named: boolean) {
  return phaseRuns(rows).map((run) => (
    <ReferenceArea
      key={run.from}
      x1={run.from}
      x2={run.to}
      fill={PHASE_KIND_COLORS[run.kind]}
      fillOpacity={0.1}
      strokeOpacity={0}
      label={named ? <PhaseName kind={run.kind} /> : undefined}
    />
  ));
}

function Swatch({ color, faded = false, className, children }: { color: string; faded?: boolean; className?: string; children: ReactNode }) {
  return (
    <li className={cn("flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground", className)}>
      <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: color, opacity: faded ? 0.35 : 1 }} />
      {children}
    </li>
  );
}

const barCursor = { fill: "oklch(1 0 0 / 0.07)" };
const SYNC_ID = "diet-periods";

/**
 * O que se comeu e o que isso fez no peso, por check-in: em cima, a caloria média por dia (cada cor é a parte de um macro,
 * 4, 4 e 9 kcal por grama, ajustadas para somar a caloria); embaixo, na mesma coluna, o ganho ou a perda por dia até o
 * check-in seguinte. Dois gráficos com o mesmo eixo, e não dois eixos num só; apontar um mostra também o outro. As fases
 * vão no fundo dos dois.
 */
export function PeriodsChart({ periods, window }: { periods: DietPeriod[]; window: ChartWindow }) {
  const rows = periods.filter((period) => inWindow(window)(period.startDate)).map(toRow);

  if (rows.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">Nenhum check-in neste período.</p>;
  }

  const hasKcal = rows.some((row) => row.kcal !== null);
  const kinds = [...new Set(phaseRuns(rows).map((run) => run.kind))];

  return (
    <div data-testid="diet-periods-chart">
      <ul aria-label="Legenda" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {hasKcal
          ? MACRO_SERIES.map(([key, label]) => (
              <Swatch key={key} color={MACRO_COLORS[key]}>
                {label}
              </Swatch>
            ))
          : null}
        {kinds.length > 0 ? <li className="ml-auto text-[length:var(--fs-11)] text-muted-foreground max-sm:hidden">Fundo:</li> : null}
        {kinds.map((kind) => (
          // No celular, as cores das fases já estão na legenda do peso, logo acima.
          <Swatch key={kind} color={PHASE_KIND_COLORS[kind]} faded className="max-sm:hidden">
            {PHASE_KIND_LABELS[kind]}
          </Swatch>
        ))}
      </ul>

      <h3 className="mb-1 text-[length:var(--fs-11)] text-muted-foreground">Calorias por dia</h3>
      {hasKcal ? (
        <ChartFrame className="h-[240px] sm:h-[270px]" data-testid="diet-macros-chart">
          <BarChart data={rows} margin={{ ...MARGIN, top: 4 }} syncId={SYNC_ID}>
            {phaseAreas(rows, true)}
            <XAxis dataKey="label" hide />
            {/* Folga no alto: o nome da fase e a caloria em cima da barra. */}
            <YAxis domain={[0, (max: number) => Math.ceil((max * 1.2) / 500) * 500]} tick={axisTick} axisLine={false} tickLine={false} width={AXIS_WIDTH} tickFormatter={(value: number) => formatNumber(value)} />
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.55} />
            <Tooltip cursor={barCursor} content={({ active, payload }) => (active ? <MacrosTip row={payload?.[0]?.payload as PeriodRow | undefined} /> : null)} />
            {MACRO_SERIES.map(([key, label]) => (
              <Bar key={key} dataKey={key} name={label} stackId="kcal" fill={MACRO_COLORS[key]} maxBarSize={26} radius={key === "fat" ? [3, 3, 0, 0] : 0} isAnimationActive={false}>
                {key === "fat" ? <LabelList dataKey="kcal" content={<KcalLabel count={rows.length} />} /> : null}
              </Bar>
            ))}
          </BarChart>
        </ChartFrame>
      ) : (
        <div className="grid h-[120px] place-items-center rounded-2xl border border-dashed border-border/70 px-6 text-center text-sm text-muted-foreground" data-testid="diet-macros-empty">
          As calorias aparecem quando as dietas do período tiverem os números.
        </div>
      )}

      <div className="mt-4 mb-1 flex flex-wrap items-center gap-x-4 gap-y-1">
        <h3 className="text-[length:var(--fs-11)] text-muted-foreground">Ganho ou perda por dia</h3>
        <ul aria-label="Legenda do ganho ou perda" className="flex items-center gap-x-4">
          <Swatch color="var(--chart-up)">Ganho</Swatch>
          <Swatch color="var(--chart-down)">Perda</Swatch>
        </ul>
      </div>
      <ChartFrame className="h-[200px] sm:h-[190px]" data-testid="diet-grams-chart">
        <BarChart data={rows} margin={{ ...MARGIN, top: 4 }} syncId={SYNC_ID}>
          {phaseAreas(rows, !hasKcal)}
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} minTickGap={4} />
          <YAxis tick={axisTick} axisLine={false} tickLine={false} width={AXIS_WIDTH} tickFormatter={(value: number) => formatNumber(value)} />
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.55} />
          <ReferenceLine y={0} stroke="var(--border)" />
          <Tooltip cursor={barCursor} content={({ active, payload }) => (active ? <RateTip row={payload?.[0]?.payload as PeriodRow | undefined} /> : null)} />
          <Bar dataKey="rate" maxBarSize={26} radius={[3, 3, 3, 3]} isAnimationActive={false}>
            {rows.map((row) => (
              <Cell key={row.label} fill={(row.rate ?? 0) >= 0 ? "var(--chart-up)" : "var(--chart-down)"} />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>

      <div className="sr-only">
        <table>
          <caption>Calorias, macros e ganho ou perda de peso por dia em cada check-in do período</caption>
          <tbody>
            {rows.map(({ label, period, kcal, rate }) => (
              <tr key={label}>
                <td>{label}</td>
                <td>{formatPeriod(period.startDate, period.lastDate)}</td>
                <td>{period.phase ? PHASE_KIND_LABELS[period.phase.kind] : ""}</td>
                <td>{kcal === null ? "calorias não calculadas" : formatKcal(kcal)}</td>
                <td>{kcal === null ? "" : `${formatNumber(period.average.macros.proteinG)} g de proteína, ${formatNumber(period.average.macros.carbsG)} g de carboidrato, ${formatNumber(period.average.macros.fatG)} g de gordura`}</td>
                <td>{rate === null ? "sem variação de peso" : formatSignedGrams(rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MacrosTip({ row }: { row?: PeriodRow }) {
  if (!row) return null;
  const { period } = row;
  const { macros } = period.average;
  const diets = dietsOfPeriod(period.plans).current.map((entry) => entry.summary.label).join(", ");

  return (
    <div className={tooltipBox}>
      <p className="text-[length:var(--fs-11)] font-medium">
        {[row.label, formatDateShort(period.startDate), diets].filter(Boolean).join(" · ")}
      </p>
      {row.kcal === null ? (
        <p className="mt-2 text-[length:var(--fs-10)] text-muted-foreground">Calorias não calculadas</p>
      ) : (
        <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
          <p className="flex justify-between gap-4 text-muted-foreground">
            Calorias{period.average.complete ? "" : " (parcial)"} <span className="font-mono text-foreground">{formatKcal(row.kcal)}</span>
          </p>
          {MACRO_SERIES.map(([key, label]) => (
            <p key={key} className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-[2px]" style={{ backgroundColor: MACRO_COLORS[key] }} />
              {label}
              <span className="ml-auto font-mono text-foreground">{formatNumber({ protein: macros.proteinG, carbs: macros.carbsG, fat: macros.fatG }[key])} g</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function RateTip({ row }: { row?: PeriodRow }) {
  if (!row) return null;
  const { weight, next } = row.period;

  return (
    <div className={tooltipBox}>
      <p className="flex justify-between gap-4 text-[length:var(--fs-11)] font-medium">
        {row.label} <span className="font-mono">{row.rate === null ? "—" : formatSignedGrams(row.rate)}</span>
      </p>
      <p className="mt-1 text-[length:var(--fs-10)] text-muted-foreground">
        {weight && next ? `${weight.approx ? "≈ " : ""}${formatSignedKg(weight.deltaKg)} em ${weight.days} dias, até ${formatDateShort(next.date)}` : row.period.current ? "O peso vem no próximo check-in" : "Sem peso nas duas pontas"}
      </p>
    </div>
  );
}
