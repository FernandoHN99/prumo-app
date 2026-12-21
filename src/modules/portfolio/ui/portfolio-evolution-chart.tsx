"use client";

import { useQueryState } from "nuqs";
import { useMemo, useState, useTransition } from "react";
import {
  Bar,
  BarChart,
  Brush,
  Cell,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import type { OverviewHistoryPoint } from "@/modules/portfolio/application/get-overview-data";
import { categoryColor } from "@/modules/portfolio/presentation/category-colors";
import { formatBrl, formatMonthCompact } from "@/modules/portfolio/presentation/portfolio-format";
import { useTouchTooltip } from "@/components/product/use-touch-tooltip";

type StackMode = "total" | "class" | "currency";

type ChartRow = {
  month: string;
  label: string;
  total: number;
} & Record<string, number | string>;

const STACK_MODES: { key: StackMode; label: string }[] = [
  { key: "total", label: "Total" },
  { key: "class", label: "Classe" },
  { key: "currency", label: "Moeda" },
];

const PRESETS: { key: string; label: string; months: number | "ytd" | "all" }[] = [
  { key: "6m", label: "6M", months: 6 },
  { key: "12m", label: "12M", months: 12 },
  { key: "ytd", label: "YTD", months: "ytd" },
  { key: "all", label: "Tudo", months: "all" },
];

export function PortfolioEvolutionChart({
  history,
  selectedMonth,
  classLabels,
  currencyLabels,
}: {
  history: OverviewHistoryPoint[];
  selectedMonth: string;
  classLabels: string[];
  currencyLabels: string[];
}) {
  const [, startTransition] = useTransition();
  const [, setMonth] = useQueryState("mes", { shallow: false, startTransition });
  const touch = useTouchTooltip();
  const [stackMode, setStackMode] = useState<StackMode>("total");
  const [range, setRange] = useState<[number, number]>([
    Math.max(history.length - 12, 0),
    Math.max(history.length - 1, 0),
  ]);

  const data = useMemo<ChartRow[]>(
    () =>
      history.map((point) => ({
        month: point.month,
        label: formatMonthCompact(point.date),
        total: point.totalBrl,
        ...point.byClass,
        ...point.byCurrency,
      })),
    [history],
  );

  const series =
    stackMode === "total" ? ["total"] : stackMode === "class" ? classLabels : currencyLabels;
  const visibleData = data.slice(range[0], range[1] + 1);
  const monthByLabel = useMemo(
    () => new Map(data.map((row) => [row.label, row.month])),
    [data],
  );

  const rangeFor = (months: number | "ytd" | "all"): [number, number] => {
    const lastIndex = Math.max(history.length - 1, 0);

    if (months === "all") return [0, lastIndex];

    if (months === "ytd") {
      const year = history[lastIndex]?.date.getUTCFullYear();
      const firstOfYear = history.findIndex((point) => point.date.getUTCFullYear() === year);
      return [firstOfYear === -1 ? 0 : firstOfYear, lastIndex];
    }

    return [Math.max(lastIndex - months + 1, 0), lastIndex];
  };

  // O período escolhido fica marcado mesmo quando outro dá a mesma faixa (em dezembro, com o ano completo, 12M e YTD
  // coincidem): sem isso o primeiro que bate ganhava e o YTD parecia não responder. Arrastar a faixa à mão o esquece.
  const [chosenPreset, setChosenPreset] = useState<string | null>(null);
  const matchesRange = (months: number | "ytd" | "all") => {
    const [from, to] = rangeFor(months);

    return from === range[0] && to === range[1];
  };
  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setChosenPreset(preset.key);
    setRange(rangeFor(preset.months));
  };
  const chosen = PRESETS.find((preset) => preset.key === chosenPreset);
  const activePreset = chosen && matchesRange(chosen.months) ? chosen.key : PRESETS.find((preset) => matchesRange(preset.months))?.key;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className={segmentedRoot({ dense: true })}>
          {STACK_MODES.map((mode) => (
            <button
              key={mode.key}
              type="button"
              onClick={() => setStackMode(mode.key)}
              aria-pressed={stackMode === mode.key}
              className={segmentedItem({ dense: true, active: stackMode === mode.key })}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className={segmentedRoot({ dense: true })}>
          {PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => applyPreset(preset)}
              aria-pressed={activePreset === preset.key}
              className={segmentedItem({ dense: true, active: activePreset === preset.key })}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <ChartFrame className="h-[300px]" touch={touch}>
        <BarChart
          data={data}
          margin={{ top: 8, right: 4, bottom: 0, left: 4 }}
          onClick={(state) => {
            const month = monthByLabel.get(String(state?.activeLabel ?? ""));

            // No toque (spec 078), tocar mostra a indicação; o mês muda pela
            // faixa de competências. No mouse, o clique abre a competência.
            if (month && !touch.isTouch()) {
              void setMonth(month);
            }
          }}
        >
          <XAxis
            axisLine={false}
            dataKey="label"
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            tickLine={false}
          />
          <YAxis
            axisLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            tickFormatter={(value: number) => formatBrl(value, { compact: true })}
            tickLine={false}
            width={62}
          />
          <Tooltip
            cursor={{ fill: "oklch(1 0 0 / 0.04)" }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) {
                return null;
              }

              const total = payload.reduce(
                (sum, item) => sum + (typeof item.value === "number" ? item.value : 0),
                0,
              );

              return (
                <div className="rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
                  <p className="text-[length:var(--fs-11)] font-medium text-foreground">{label}</p>
                  <p className="mt-1 font-mono text-xs text-foreground">{formatBrl(total)}</p>
                  {stackMode === "total" ? null : (
                    <div className="mt-2 space-y-1">
                      {payload
                        .filter((item) => typeof item.value === "number" && item.value > 0)
                        .map((item) => (
                          <div key={item.name} className="flex items-center gap-2">
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: item.color }}
                            />
                            <span className="text-[length:var(--fs-10)] text-muted-foreground">{item.name}</span>
                            <span className="ml-auto font-mono text-[length:var(--fs-10)] text-muted-foreground">
                              {formatBrl(Number(item.value), { compact: true })}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              );
            }}
          />
          {series.map((key) => (
            <Bar key={key} dataKey={key} stackId="portfolio" name={key === "total" ? "Patrimônio" : key}>
              {visibleData.map((row) => (
                <Cell
                  key={row.month}
                  fill={key === "total" ? "var(--primary)" : categoryColor(key)}
                  fillOpacity={row.month === selectedMonth ? 1 : 0.42}
                />
              ))}
            </Bar>
          ))}
          <Brush
            dataKey="label"
            height={26}
            startIndex={range[0]}
            endIndex={range[1]}
            onChange={(next) => {
              if (typeof next.startIndex === "number" && typeof next.endIndex === "number") {
                if (next.startIndex !== range[0] || next.endIndex !== range[1]) {
                  setChosenPreset(null);
                }

                setRange([next.startIndex, next.endIndex]);
              }
            }}
            fill="oklch(1 0 0 / 0.02)"
            stroke="var(--border)"
            travellerWidth={8}
          />
        </BarChart>
      </ChartFrame>
    </div>
  );
}
