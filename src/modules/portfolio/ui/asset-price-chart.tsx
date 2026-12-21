"use client";

import { useState } from "react";
import {
  Line,
  LineChart,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { cn } from "@/lib/utils";
import { monthFromKey } from "@/modules/portfolio/domain/position-history";
import { formatBrl, formatPercent, formatPriceBrl } from "@/modules/portfolio/presentation/portfolio-format";
import { formatUsd, monthLabel } from "@/modules/portfolio/presentation/position-page";
import type { PriceHistory, PricePoint } from "@/modules/quotes/domain/price-history";

type Currency = "BRL" | "USD";

export type PriceMarker = { day: string; kind: "CONTRIBUTION" | "WITHDRAWAL"; unitPriceBrl: number };
type RangeKey = "6m" | "12m" | "36m" | "all";

type PriceRow = {
  t: number;
  point: PricePoint;
  value: number | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });

/**
 * Cotação do ativo: o fechamento de cada mês, a cotação mais recente daquele
 * mês, num eixo de tempo. Mostra o mês selecionado e o preço médio estimado da
 * posição.
 */
export function AssetPriceChart({
  prices,
  symbol,
  selectedMonth,
  averagePriceBrl,
  averageLabel,
  markers = [],
}: {
  prices: PriceHistory;
  symbol: string;
  selectedMonth: string;
  averagePriceBrl: number | null;
  averageLabel: string;
  /** Aportes e retiradas (spec 056), no dia e no preço da movimentação. */
  markers?: PriceMarker[];
}) {
  const canUseUsd = symbol !== "USD" && prices.points.some((point) => point.valueUsd !== null);
  const [currency, setCurrency] = useState<Currency>("BRL");
  const [rangeKey, setRangeKey] = useState<RangeKey>("all");
  const activeCurrency: Currency = canUseUsd ? currency : "BRL";
  const activeRange: RangeKey = rangeKey;

  const points = prices.points;
  const lastT = points.at(-1)?.t ?? 0;
  const startT =
    activeRange === "6m"
      ? lastT - 183 * DAY_MS
      : activeRange === "12m"
        ? lastT - 366 * DAY_MS
        : activeRange === "36m"
          ? lastT - 3 * 366 * DAY_MS
          : (points[0]?.t ?? 0);

  const rows: PriceRow[] = points
    .filter((point) => point.t >= startT)
    .map((point) => ({ t: point.t, point, value: activeCurrency === "BRL" ? point.valueBrl : point.valueUsd }))
    .filter((row) => row.value !== null);

  if (points.length === 0) {
    return (
      <div className="grid h-[240px] place-items-center rounded-xl border border-dashed border-border/70 px-6 text-center text-[length:var(--fs-11)] text-muted-foreground">
        Sem cotações registradas para {symbol}.
      </div>
    );
  }

  const first = rows[0];
  const last = rows.at(-1);
  const firstValue = first?.value ?? null;
  const lastValue = last?.value ?? null;
  const change = firstValue && lastValue ? (lastValue / firstValue - 1) * 100 : null;
  const domain: [number, number] = [first?.t ?? startT, last?.t ?? lastT];
  const ticks = timeTicks(domain[0], domain[1]);
  const selectedStart = monthFromKey(selectedMonth).getTime();
  const selectedEnd = new Date(Date.UTC(new Date(selectedStart).getUTCFullYear(), new Date(selectedStart).getUTCMonth() + 1, 0)).getTime();
  const format = (value: number) => (activeCurrency === "BRL" ? formatPriceBrl(value) : `US$ ${formatUsd(value)}`);
  // Os marcadores ficam no preço em reais da movimentação; no gráfico em dólar,
  // somem.
  const visibleMarkers =
    activeCurrency === "BRL"
      ? markers
          .map((marker) => ({ ...marker, t: Date.parse(`${marker.day}T00:00:00.000Z`) }))
          .filter((marker) => marker.t >= domain[0] && marker.t <= domain[1] + DAY_MS * 31)
      : [];

  const ranges: { key: RangeKey; label: string }[] = [
    { key: "6m", label: "6M" },
    { key: "12m", label: "12M" },
    { key: "36m", label: "3A" },
    { key: "all", label: "Tudo" },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {canUseUsd ? (
            <Segmented
              label="Moeda do gráfico"
              options={[
                { key: "BRL", label: "R$" },
                { key: "USD", label: "US$" },
              ]}
              value={activeCurrency}
              onChange={(next) => setCurrency(next as Currency)}
            />
          ) : null}
          {change !== null ? (
            <span
              data-testid="price-range-change"
              className={cn(
                "rounded-full px-2 py-0.5 font-mono text-[length:var(--fs-10)] font-semibold",
                change >= 0 ? "bg-chart-up/12 text-chart-up" : "bg-chart-down/12 text-chart-down",
              )}
            >
              {formatPercent(change)} no período
            </span>
          ) : null}
        </div>
        <Segmented
          label="Período do gráfico"
          options={ranges}
          value={activeRange}
          onChange={(next) => setRangeKey(next as RangeKey)}
        />
      </div>

      <ul aria-label="Legenda" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <li className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
          <span className="h-0.5 w-3.5 rounded-full bg-primary" />
          Fechamento do mês
        </li>
        {averagePriceBrl !== null && activeCurrency === "BRL" ? (
          <li className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground">
            <span className="w-3.5 border-t border-dashed border-warning-foreground" />
            {averageLabel}
          </li>
        ) : null}
        {visibleMarkers.length > 0 ? (
          <li className="flex items-center gap-1.5 text-[length:var(--fs-11)] text-muted-foreground" data-testid="price-markers-legend">
            <span className="size-2 rounded-full bg-chart-up" />
            Aporte
            <span className="ml-1.5 size-2 rounded-full bg-chart-down" />
            Retirada
          </li>
        ) : null}
      </ul>

      <ChartFrame className="h-[260px]" data-testid="asset-price-chart">
        <LineChart data={rows} margin={{ top: 16, right: 8, bottom: 0, left: 4 }}>
          <XAxis
            axisLine={false}
            dataKey="t"
            type="number"
            scale="time"
            domain={domain}
            ticks={ticks}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            tickFormatter={(value: number) => monthLabel(new Date(value).toISOString().slice(0, 7))}
            tickLine={false}
          />
          <YAxis
            axisLine={false}
            domain={["auto", "auto"]}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            tickFormatter={(value: number) =>
              activeCurrency === "BRL"
                ? formatBrl(value, { compact: true })
                : `US$ ${value.toLocaleString("pt-BR", { notation: "compact", maximumFractionDigits: 1 })}`
            }
            tickLine={false}
            width={62}
          />
          <ReferenceArea
            x1={selectedStart}
            x2={selectedEnd}
            fill="var(--primary)"
            fillOpacity={0.07}
            ifOverflow="hidden"
          />
          {averagePriceBrl !== null && activeCurrency === "BRL" ? (
            <ReferenceLine
              y={averagePriceBrl}
              stroke="var(--warning-foreground)"
              strokeOpacity={0.7}
              strokeDasharray="5 4"
              ifOverflow="extendDomain"
            />
          ) : null}
          <Tooltip
            cursor={{ stroke: "oklch(1 0 0 / 0.12)" }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as PriceRow | undefined;

              if (!active || !row) {
                return null;
              }

              return (
                <div className="rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
                  <p className="text-[length:var(--fs-11)] font-medium text-foreground">{pointLabel(row.point)}</p>
                  <p className="mt-1 font-mono text-xs text-foreground">
                    {row.value === null ? "—" : format(row.value)}
                  </p>
                  <p className="mt-1 text-[length:var(--fs-10)] text-muted-foreground">
                    Cotação de {dayFormat.format(new Date(row.t))}
                  </p>
                </div>
              );
            }}
          />
          {visibleMarkers.map((marker, index) => (
            <ReferenceDot
              key={`${marker.day}-${index}`}
              x={marker.t}
              y={marker.unitPriceBrl}
              r={4}
              fill={marker.kind === "CONTRIBUTION" ? "var(--chart-up)" : "var(--chart-down)"}
              stroke="var(--card)"
              strokeWidth={1.5}
              ifOverflow="extendDomain"
            />
          ))}
          <Line
            dataKey="value"
            name="Fechamento do mês"
            type="linear"
            stroke="var(--primary)"
            strokeWidth={2}
            dot={{ r: 2, fill: "var(--primary)", strokeWidth: 0 }}
            activeDot={{ r: 4, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
            connectNulls
          />
        </LineChart>
      </ChartFrame>

      <div className="sr-only">
        <table>
          <caption>Cotação de {symbol} por mês</caption>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Origem</th>
              <th scope="col">Valor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.point.month}>
                <th scope="row">{dayFormat.format(new Date(row.t))}</th>
                <td>{pointLabel(row.point)}</td>
                <td>{format(row.value!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Segmented({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className={segmentedRoot({ dense: true })}>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className={segmentedItem({ dense: true, active: value === option.key })}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Marcas no último dia dos meses, onde fica o fechamento de cada mês, no
 * máximo sete.
 */
function timeTicks(start: number, end: number) {
  if (end <= start) {
    return [start];
  }

  const startDate = new Date(start);
  const endDate = new Date(end);
  const months =
    (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 + endDate.getUTCMonth() - startDate.getUTCMonth();
  const step = [1, 2, 3, 6, 12, 24].find((candidate) => months / candidate <= 7) ?? 24;
  const ticks: number[] = [];
  let year = startDate.getUTCFullYear();
  let month = startDate.getUTCMonth();

  for (;;) {
    const lastDay = Date.UTC(year, month + 1, 0);

    if (lastDay > end) {
      break;
    }

    if (lastDay >= start && (year * 12 + month) % step === step - 1) {
      ticks.push(lastDay);
    }

    month += 1;

    if (month === 12) {
      month = 0;
      year += 1;
    }
  }

  return ticks;
}

function pointLabel(point: PricePoint) {
  return point.open ? `Última cotação de ${monthLabel(point.month)}` : `Fechamento de ${monthLabel(point.month)}`;
}
