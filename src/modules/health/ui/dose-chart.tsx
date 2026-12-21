"use client";

import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { formatCompetenceLong } from "@/lib/competence";
import { DOSE_UNIT_LABELS, formatDose, formatDoseNumber, type DoseUnit } from "@/modules/health/domain/dose";
import type { PeriodSummary } from "@/modules/health/domain/summary";
import { formatDayHeading } from "@/modules/health/domain/time";
import { pluralDoses } from "@/modules/health/ui/health-format";

// Consumo do período (spec 120): uma barra por dia num mês, ou por mês em vários meses e no ano todo. Uma série
// só, em `primary`: a barra não é alta nem queda, então fica fora do azul e do laranja de Investimentos. A
// altura diz o total do dia (ou do mês) na unidade do remédio; o tooltip traz as doses e o total, e a tabela
// só para leitores de tela repete os números (guia de estilos, "Gráficos e acessibilidade").

type Row = { key: string; label: string; value: number; totalMilli: number; count: number; future: boolean };

export function DoseChart({ summary, unit }: { summary: PeriodSummary; unit: DoseUnit }) {
  const byDay = summary.granularity === "day";
  const rows: Row[] = summary.buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    value: bucket.totalMilli / 1000,
    totalMilli: bucket.totalMilli,
    count: bucket.count,
    future: bucket.future,
  }));
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const unitLabel = DOSE_UNIT_LABELS[unit];

  return (
    <div data-testid="dose-chart" data-granularity={summary.granularity}>
      <ul aria-label="Legenda" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <li className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
          <span className="size-2.5 rounded-[3px] bg-primary" />
          Total {byDay ? "por dia" : "por mês"} ({unitLabel})
        </li>
      </ul>

      <ChartFrame className="h-[260px]">
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
          <XAxis axisLine={false} dataKey="label" tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickLine={false} minTickGap={byDay ? 6 : 8} />
          <YAxis
            axisLine={false}
            allowDecimals
            // Sem dose no período o eixo vai de 0 a 1, em vez de ticks como "0,001".
            domain={[0, (max: number) => (max > 0 ? max : 1)]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            tickFormatter={(value: number) => formatDoseNumber(Math.round(value * 1000))}
            tickLine={false}
            width={44}
          />
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.55} />
          <Tooltip
            cursor={{ fill: "oklch(1 0 0 / 0.04)" }}
            content={({ active, payload }) => {
              const key = (payload?.[0]?.payload as Row | undefined)?.key;
              const row = key ? byKey.get(key) : undefined;

              if (!active || !row) {
                return null;
              }

              return (
                <div className="min-w-[160px] rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur" data-testid="dose-chart-tooltip">
                  <p className="text-[length:var(--fs-11)] font-medium text-foreground">{byDay ? formatDayHeading(row.key) : formatCompetenceLong(row.key)}</p>
                  <div className="mt-2 space-y-1 text-[length:var(--fs-10)]">
                    <p className="flex items-center justify-between gap-4 text-muted-foreground">
                      Doses <span className="font-mono text-foreground">{row.count}</span>
                    </p>
                    <p className="flex items-center justify-between gap-4 text-muted-foreground">
                      Total <span className="font-mono text-foreground">{formatDose(row.totalMilli, unit)}</span>
                    </p>
                  </div>
                </div>
              );
            }}
          />
          <Bar dataKey="value" name="Total" maxBarSize={byDay ? 22 : 40} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {rows.map((row) => (
              <Cell key={row.key} fill="var(--primary)" fillOpacity={row.future ? 0 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ChartFrame>

      <div className="sr-only">
        <table>
          <caption>Consumo {byDay ? "por dia" : "por mês"} no período</caption>
          <thead>
            <tr>
              <th>{byDay ? "Dia" : "Mês"}</th>
              <th>Doses</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((row) => row.count > 0)
              .map((row) => (
                <tr key={row.key}>
                  <td>{byDay ? formatDayHeading(row.key) : formatCompetenceLong(row.key)}</td>
                  <td>{pluralDoses(row.count)}</td>
                  <td>{formatDose(row.totalMilli, unit)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
