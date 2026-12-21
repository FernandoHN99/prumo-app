"use client";

import { useState } from "react";
import { Bar, BarChart, Cell, LabelList, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame } from "@/components/product/chart-frame";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { cn } from "@/lib/utils";
import type { PositionSummary } from "@/modules/portfolio/domain/position-history";
import type { UsdPerformanceResult } from "@/modules/portfolio/domain/usd-performance";
import { formatBrl } from "@/modules/portfolio/presentation/portfolio-format";
import { formatSignedBrl, monthLabel } from "@/modules/portfolio/presentation/position-page";

type Mode = "since-entry" | "month";
type Tone = "total" | "price" | "flow" | "change" | "neutral";

type WaterfallBar = {
  key: string;
  label: string;
  description: string;
  value: number;
  range: [number, number];
  tone: Tone;
  signed: boolean;
};

// Aportes e resgates em roxo, longe do azul e do laranja de alta e queda
// (spec 038).
const FLOW_COLOR = "#cc79a7";

/**
 * Decomposição da variação em cascata: valor de partida, ganho de preço,
 * aportes e resgates e valor de chegada. Em saldos sem cotação, só a variação.
 */
export function PositionAttribution({
  summary,
  quoted,
  usd = null,
}: {
  summary: PositionSummary;
  quoted: boolean;
  /** Rendimento em dólar (spec 113): separa o efeito do dólar do preço do ativo, desde a entrada. */
  usd?: UsdPerformanceResult | null;
}) {
  const [mode, setMode] = useState<Mode>("since-entry");
  // O efeito do dólar só separa o preço quando os dois fecham: sem vendas, o efeito de preço é o rendimento em aberto.
  const fx =
    usd?.ok && !usd.performance.hasRealized && Math.abs((summary.priceGainBrl ?? 0) - usd.performance.openGainBrl) < 1
      ? usd.performance.fxOpenBrl
      : 0;
  const bars = mode === "since-entry" ? sinceEntryBars(summary, quoted, fx) : monthBars(summary, quoted);
  const emptyText =
    mode === "month"
      ? monthEmptyText(summary)
      : summary.startValueBrl === null
        ? "A posição ainda não existia nesta competência."
        : "A posição tem uma única competência até aqui.";

  return (
    <section className="premium-panel @container rounded-[24px] p-5 sm:p-7" aria-labelledby="attribution-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="attribution-title" className="text-base font-semibold tracking-[-0.025em]">
          De onde veio a variação
        </h2>
        <div role="group" aria-label="Período da decomposição" className={segmentedRoot({ dense: true })}>
          {(
            [
              { key: "since-entry", label: summary.firstMonth ? `Desde ${monthLabel(summary.firstMonth)}` : "Desde a entrada" },
              { key: "month", label: "No mês" },
            ] as const
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={mode === option.key}
              onClick={() => setMode(option.key)}
              className={segmentedItem({ dense: true, active: mode === option.key })}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {bars === null ? (
        <div className="mt-6 grid h-[200px] place-items-center rounded-xl border border-dashed border-border/70 px-6 text-center text-[length:var(--fs-11)] text-muted-foreground">
          {emptyText}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,1.3fr)_minmax(220px,1fr)] @3xl:items-center">
          <div className="w-full overflow-x-auto" data-testid="attribution-chart">
            <ChartFrame className="h-[220px]" style={{ minWidth: bars.length > 5 ? 560 : undefined }} scrollsSideways={bars.length > 5}>
              <BarChart data={bars} margin={{ top: 22, right: 4, bottom: 0, left: 4 }} barCategoryGap="22%">
                <XAxis
                  axisLine={false}
                  dataKey="label"
                  interval={0}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                  tickLine={false}
                />
                <YAxis
                  axisLine={false}
                  domain={[(min: number) => Math.min(0, min), "auto"]}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                  tickFormatter={(value: number) => formatBrl(value, { compact: true })}
                  tickLine={false}
                  width={62}
                />
                <Tooltip
                  cursor={{ fill: "oklch(1 0 0 / 0.04)" }}
                  content={({ active, payload }) => {
                    const bar = payload?.[0]?.payload as WaterfallBar | undefined;

                    if (!active || !bar) {
                      return null;
                    }

                    return (
                      <div className="max-w-[240px] rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
                        <p className="text-[length:var(--fs-11)] font-medium text-foreground">{bar.description}</p>
                        <p className="mt-1 font-mono text-xs text-foreground">
                          {bar.signed ? formatSignedBrl(bar.value) : formatBrl(bar.value)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="range" radius={[4, 4, 4, 4]} maxBarSize={56} isAnimationActive={false}>
                  {bars.map((bar) => (
                    <Cell key={bar.key} fill={barColor(bar)} fillOpacity={bar.tone === "total" ? 0.42 : 0.9} />
                  ))}
                  {/* Barras de altura zero não recebem rótulo, então o índice
                      do rótulo não é o da barra; a chave identifica a barra. */}
                  <LabelList
                    dataKey="key"
                    content={(props) => {
                      const bar = bars.find((entry) => entry.key === props.value);
                      const box = props.viewBox;

                      if (!bar || !box || !("width" in box)) {
                        return null;
                      }

                      const x = Number(box.x ?? 0) + Number(box.width ?? 0) / 2;
                      const top = Math.min(Number(box.y ?? 0), Number(box.y ?? 0) + Number(box.height ?? 0));

                      return (
                        <text
                          x={x}
                          y={top - 6}
                          className="font-mono"
                          fill="var(--foreground)"
                          fillOpacity={0.8}
                          fontSize={10}
                          textAnchor="middle"
                        >
                          {compactValue(bar)}
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ChartFrame>
          </div>

          <dl className="space-y-2.5" data-testid="attribution-values">
            {bars.map((bar) => (
              <div key={bar.key} className="flex items-center gap-2.5">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: barColor(bar), opacity: bar.tone === "total" ? 0.6 : 1 }} />
                <dt className="text-xs text-foreground/80">{bar.description}</dt>
                <dd
                  className={cn(
                    "ml-auto shrink-0 font-mono text-xs",
                    bar.tone !== "neutral" && bar.signed && bar.value > 0
                      ? "text-primary"
                      : bar.tone !== "neutral" && bar.signed && bar.value < 0
                        ? "text-destructive"
                        : "text-foreground",
                  )}
                >
                  {bar.signed ? formatSignedBrl(bar.value) : formatBrl(bar.value)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

    </section>
  );
}

function sinceEntryBars(summary: PositionSummary, quoted: boolean, fx: number): WaterfallBar[] | null {
  const start = summary.startValueBrl;
  const end = summary.endValueBrl;

  if (start === null || end === null || !summary.firstMonth || (summary.stepCount === 0 && summary.segments <= 1 && summary.state === "present")) {
    return null;
  }

  const endLabel = monthLabel(summary.selectedMonth);
  const startLabel = monthLabel(summary.firstMonth);

  if (summary.attributionSource && summary.attributionSource !== "estimated") {
    return recordedBars(start, end, startLabel, endLabel, summary.priceGainBrl ?? 0, summary.flowsBrl ?? 0,
      summary.capitalizedIncomeBrl ?? 0, summary.internalBrl ?? 0, summary.openingBrl ?? 0, summary.unexplainedBrl ?? 0, fx);
  }

  if (quoted && summary.priceGainBrl !== null && summary.flowsBrl !== null) {
    return cascade([
      { key: "start", label: startLabel, description: `Entrada em ${startLabel}`, value: start, tone: "total" },
      { key: "price", label: "Preço", description: "Ganho de preço", value: summary.priceGainBrl, tone: "price" },
      { key: "flow", label: "Aportes", description: "Aportes e resgates", value: summary.flowsBrl, tone: "flow" },
      { key: "end", label: endLabel, description: `Valor em ${endLabel}`, value: end, tone: "total" },
    ]);
  }

  return cascade([
    { key: "start", label: startLabel, description: `Entrada em ${startLabel}`, value: start, tone: "total" },
    { key: "change", label: "Variação", description: "Variação do saldo", value: end - start, tone: "change" },
    { key: "end", label: endLabel, description: `Valor em ${endLabel}`, value: end, tone: "total" },
  ]);
}

function monthBars(summary: PositionSummary, quoted: boolean): WaterfallBar[] | null {
  const step = summary.monthStep;
  const current = summary.current;

  if (!step || !current) {
    return null;
  }

  const fromLabel = monthLabel(step.fromMonth);
  const toLabel = monthLabel(step.month);
  const start = current.valueBrl - step.changeBrl;

  if (step.source && step.source !== "estimated") {
    return recordedBars(start, current.valueBrl, step.fromMonth === step.month ? "Abertura" : fromLabel, toLabel,
      step.priceEffectBrl ?? 0, step.flowBrl ?? 0, step.capitalizedIncomeBrl ?? 0,
      step.internalBrl ?? 0, step.openingBrl ?? 0, step.unexplainedBrl ?? 0);
  }

  if (quoted && step.priceEffectBrl !== null && step.flowBrl !== null) {
    return cascade([
      { key: "start", label: fromLabel, description: `Valor em ${fromLabel}`, value: start, tone: "total" },
      { key: "price", label: "Preço", description: "Ganho de preço", value: step.priceEffectBrl, tone: "price" },
      { key: "flow", label: "Aportes", description: "Aportes e resgates", value: step.flowBrl, tone: "flow" },
      { key: "end", label: toLabel, description: `Valor em ${toLabel}`, value: current.valueBrl, tone: "total" },
    ]);
  }

  return cascade([
    { key: "start", label: fromLabel, description: `Valor em ${fromLabel}`, value: start, tone: "total" },
    { key: "change", label: "Variação", description: "Variação do saldo", value: step.changeBrl, tone: "change" },
    { key: "end", label: toLabel, description: `Valor em ${toLabel}`, value: current.valueBrl, tone: "total" },
  ]);
}

function recordedBars(start: number, end: number, startLabel: string, endLabel: string, price: number, flows: number, income: number, internal: number, opening: number, unexplained: number, fx = 0): WaterfallBar[] {
  // Centavos de arredondamento entram no preço (ou no rendimento, sem cotação)
  // em vez de aparecer como variação sem registro (spec 073).
  if (Math.abs(unexplained) < 0.05) {
    if (price !== 0) price += unexplained;
    else income += unexplained;
    unexplained = 0;
  }
  const entries: Omit<WaterfallBar, "range" | "signed">[] = [
    { key: "start", label: startLabel, description: `Saldo de partida · ${startLabel}`, value: start, tone: "total" },
    { key: "flow", label: "Movimentos", description: "Aportes menos retiradas", value: flows, tone: "flow" },
    { key: "income", label: "Rendimento", description: "Rendimentos incorporados", value: income, tone: "change" },
    { key: "internal", label: "Transferência", description: "Transferências internas", value: internal, tone: "neutral" },
    { key: "opening", label: "Saldo inicial", description: "Saldo inicial registrado", value: opening, tone: "neutral" },
    fx !== 0
      ? { key: "price", label: "Ativo", description: "Efeito de preço do ativo", value: price - fx, tone: "price" }
      : { key: "price", label: "Preço", description: "Efeito de preço", value: price, tone: "price" },
    { key: "fx", label: "Câmbio", description: "Efeito do dólar", value: fx, tone: "price" },
    { key: "unexplained", label: "Sem registro", description: "Variação sem registro", value: unexplained, tone: "neutral" },
    { key: "end", label: endLabel, description: `Valor em ${endLabel}`, value: end, tone: "total" },
  ];
  return cascade(entries.filter((entry) => entry.tone === "total" || Math.abs(entry.value) >= 0.005));
}

function cascade(entries: Omit<WaterfallBar, "range" | "signed">[]): WaterfallBar[] {
  let running = 0;

  return entries.map((entry) => {
    if (entry.tone === "total") {
      running = entry.value;
      return { ...entry, range: [0, entry.value], signed: false };
    }

    const from = running;
    running += entry.value;
    return { ...entry, range: [Math.min(from, running), Math.max(from, running)], signed: true };
  });
}

function monthEmptyText(summary: PositionSummary) {
  if (summary.state !== "present") {
    return "Sem a posição nesta competência.";
  }

  if (!summary.previousMonth) {
    return "Primeira competência do histórico.";
  }

  return `Sem a posição em ${monthLabel(summary.previousMonth)}: ela entrou nesta competência.`;
}

function barColor(bar: WaterfallBar) {
  if (bar.tone === "total" || bar.tone === "neutral") {
    return "var(--muted-foreground)";
  }

  if (bar.tone === "flow") {
    return FLOW_COLOR;
  }

  return bar.value >= 0 ? "var(--chart-up)" : "var(--chart-down)";
}

// Rótulo curto sobre a barra, sem o símbolo da moeda, que já está no eixo: com
// ele, "+R$ 135,6 mil" invadia a barra vizinha no celular.
function compactValue(bar: WaterfallBar) {
  const formatted = new Intl.NumberFormat("pt-BR", {
    notation: "compact",
    maximumFractionDigits: 1,
    signDisplay: bar.signed ? "exceptZero" : "auto",
  }).format(bar.value);

  return formatted;
}
