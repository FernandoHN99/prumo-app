"use client";

import { useState } from "react";
import { Bar, Cell, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { Segmented } from "@/components/product/segmented";
import { addCompetenceMonths, competenceDate } from "@/lib/competence";
import type { MonthReturn } from "@/modules/portfolio/domain/projection";
import { formatBrl, formatMonthCompact, formatPercent } from "@/modules/portfolio/presentation/portfolio-format";

// Rendimento da carteira (spec 126): barras de cada mês e a linha do acumulado desde o começo do
// recorte, sem aportes nem retiradas. Cores da paleta acessível dos gráficos.

const RANGES = [
  { value: "6m", label: "6M" },
  { value: "12m", label: "12M" },
  { value: "ytd", label: "YTD" },
  { value: "all", label: "Tudo" },
] as const;

type Range = (typeof RANGES)[number]["value"];

/**
 * O acumulado encadeia os itens. Um item que atravessa meses sem competência (spec 140) entra inteiro, e o
 * acumulado fica aproximado; só um item que falta de vez (lançamento inconsistente) faz o acumulado recomeçar,
 * porque somar por cima dele pareceria completo.
 */
function accumulate(visible: MonthReturn[]) {
  let factor = 1;
  let hasGap = false;
  let hasSpan = false;
  const data = [];

  for (const [index, item] of visible.entries()) {
    if (index > 0 && visible[index - 1].month !== item.fromMonth) {
      factor = 1;
      hasGap = true;
    }
    hasSpan ||= item.spanMonths > 1;
    factor *= item.factor;
    data.push({
      label: formatMonthCompact(competenceDate(item.month)),
      fromLabel: formatMonthCompact(competenceDate(item.fromMonth)),
      spanMonths: item.spanMonths,
      month: (item.factor - 1) * 100,
      gainBrl: item.gainBrl,
      total: (factor - 1) * 100,
    });
  }

  return { data, hasGap, hasSpan };
}

export function ReturnsChart({
  returns,
  periodStart,
  selectedMonth,
}: {
  returns: MonthReturn[];
  /** "AAAA-MM" em que o período começa; o rendimento conta dos meses seguintes. */
  periodStart: string;
  selectedMonth: string;
}) {
  const [range, setRange] = useState<Range>("12m");
  // O recorte termina na competência selecionada, como os cards.
  const inPeriod = returns.filter((item) => item.month > periodStart && item.month <= selectedMonth);
  // Os recortes contam meses do calendário, não quantos meses têm rendimento.
  const after = {
    "6m": addCompetenceMonths(selectedMonth, -6),
    "12m": addCompetenceMonths(selectedMonth, -12),
    ytd: `${Number(selectedMonth.slice(0, 4)) - 1}-12`,
    all: periodStart,
  }[range];
  const visible = inPeriod.filter((item) => item.month > after);
  const { data, hasGap, hasSpan } = accumulate(visible);
  // Falta também nas pontas: o recorte começando depois do último item anterior a ele, havendo histórico
  // antes, ou a própria competência sem rendimento.
  const missingEdge =
    visible.length > 0 &&
    ((inPeriod.some((item) => item.month <= after) && visible[0].fromMonth > after) ||
      visible[visible.length - 1].month !== selectedMonth);

  return (
    <div data-testid="returns-chart">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[length:var(--fs-11)] text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-chart-up" /> Ganho no mês
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-chart-down" /> Perda no mês
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-primary" /> Acumulado
          </li>
          {hasSpan ? (
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm border border-dashed border-muted-foreground" /> Vários meses
            </li>
          ) : null}
        </ul>
        <Segmented dense label="Período do gráfico de rendimento" options={RANGES} value={range} onChange={setRange} />
      </div>

      {hasGap || missingEdge ? (
        <p className="mb-3 text-[length:var(--fs-11)] text-muted-foreground">Há meses sem dados neste recorte: o acumulado não cobre o período todo.</p>
      ) : hasSpan ? (
        <p className="mb-3 text-[length:var(--fs-11)] text-muted-foreground">
          Há meses sem competência neste recorte: as barras tracejadas cobrem vários meses, e o acumulado é aproximado.
        </p>
      ) : null}

      {data.length === 0 ? (
        <p className="grid h-[300px] place-items-center text-sm text-muted-foreground">
          Ainda não há meses para calcular o rendimento neste recorte.
        </p>
      ) : (
        <ChartFrame className="h-[300px]">
          <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
            <XAxis
              axisLine={false}
              dataKey="label"
              interval="preserveStartEnd"
              minTickGap={16}
              tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              tickLine={false}
            />
            <YAxis
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              tickFormatter={(value: number) => `${Math.round(value)}%`}
              tickLine={false}
              width={44}
            />
            <ReferenceLine y={0} stroke="var(--border)" />
            <Tooltip
              cursor={{ fill: "oklch(1 0 0 / 0.04)" }}
              content={({ active, payload, label }) => {
                const row = payload?.[0]?.payload as (typeof data)[number] | undefined;
                if (!active || !row) return null;

                return (
                  <div className="rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
                    <p className="text-[length:var(--fs-11)] font-medium text-foreground">
                      {row.spanMonths > 1 ? `${row.fromLabel} → ${label} (${row.spanMonths} meses)` : label}
                    </p>
                    <p className="mt-1 font-mono text-xs text-foreground">
                      {formatPercent(row.month)} · {formatBrl(row.gainBrl)}
                    </p>
                    <p className="mt-1 text-[length:var(--fs-10)] text-muted-foreground">Acumulado: {formatPercent(row.total)}</p>
                  </div>
                );
              }}
            />
            <Bar dataKey="month" isAnimationActive={false}>
              {data.map((row) => (
                <Cell
                  key={row.label}
                  fill={row.month >= 0 ? "var(--chart-up)" : "var(--chart-down)"}
                  // O item que atravessa meses sem competência fica mais claro e tracejado (spec 140).
                  fillOpacity={row.spanMonths > 1 ? 0.3 : 0.75}
                  stroke={row.spanMonths > 1 ? (row.month >= 0 ? "var(--chart-up)" : "var(--chart-down)") : undefined}
                  strokeDasharray={row.spanMonths > 1 ? "3 2" : undefined}
                />
              ))}
            </Bar>
            <Line dataKey="total" dot={false} isAnimationActive={false} stroke="var(--primary)" strokeWidth={2.5} type="monotone" />
          </ComposedChart>
        </ChartFrame>
      )}
    </div>
  );
}
