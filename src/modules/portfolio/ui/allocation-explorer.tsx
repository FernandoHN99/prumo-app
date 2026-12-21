"use client";

import dynamic from "next/dynamic";
import { ChartFallback } from "@/components/product/chart-fallback";

import { motion, useReducedMotion, type Transition } from "motion/react";
import { useQueryState } from "nuqs";

import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import type { FixedIncomeDuration } from "@/modules/portfolio/domain/fixed-income-duration";
import type { AllocationGroup, AllocationGroupKey } from "@/modules/portfolio/domain/rebalance";
import { RebalancePanel } from "@/modules/portfolio/ui/rebalance-panel";

const AllocationBars = dynamic(() => import("@/modules/portfolio/ui/allocation-bars").then((m) => m.AllocationBars), { loading: () => <ChartFallback /> });
const FixedIncomeDurationChart = dynamic(() => import("@/modules/portfolio/ui/fixed-income-duration-chart").then((m) => m.FixedIncomeDurationChart), { loading: () => <ChartFallback height={240} /> });

type SliceDefinition = {
  key: string;
  label: string;
  group: AllocationGroupKey;
  /** Título do gráfico do recorte. */
  chartTitle: string;
  /** Linhas de uma classe só, como as moedas do caixa. */
  parentClass?: string;
};

const CLASSIFICATIONS: { key: string; label: string; slices: SliceDefinition[] }[] = [
  {
    key: "geral",
    label: "Geral",
    slices: [
      { key: "classe", label: "Classe", group: "ASSET_CLASS", chartTitle: "Classe de ativos" },
      { key: "moeda", label: "Moeda", group: "CURRENCY", chartTitle: "Moeda" },
      { key: "estrategia", label: "Estratégia", group: "STRATEGY", chartTitle: "Estratégia" },
    ],
  },
  {
    key: "caixa",
    label: "Caixa",
    slices: [{ key: "moeda", label: "Moeda", group: "CLASS_CURRENCY", parentClass: "Caixa", chartTitle: "Caixa por moeda" }],
  },
  {
    key: "renda-fixa",
    label: "Renda Fixa",
    slices: [{ key: "subclasse", label: "Subclasse", group: "FIXED_INCOME", chartTitle: "Renda fixa por resgate" }],
  },
  {
    key: "renda-variavel",
    label: "Renda Variável",
    slices: [{ key: "subclasse", label: "Subclasse", group: "VARIABLE_INCOME", chartTitle: "Renda variável por subclasse" }],
  },
];

const SPRING: Transition = { type: "spring", stiffness: 420, damping: 36 };

/**
 * Alocação da Visão geral (spec 078): as abas Geral, Caixa, Renda Fixa e Renda
 * Variável ficam fora de comprar e vender e escolhem, juntas, o gráfico de cima
 * e as linhas de comprar e vender de baixo. A evolução e o tipo de ativo ficam
 * sempre à vista, fora deste bloco.
 */
export function AllocationExplorer({
  groups,
  fixedIncomeDuration,
}: {
  groups: AllocationGroup[];
  fixedIncomeDuration: FixedIncomeDuration;
}) {
  const [classification, setClassification] = useQueryState("corte", { defaultValue: "geral", clearOnDefault: true });
  const [slice, setSlice] = useQueryState("sub", { defaultValue: "", clearOnDefault: true });

  const activeClassification = CLASSIFICATIONS.find((entry) => entry.key === classification) ?? CLASSIFICATIONS[0];
  const activeSlice = activeClassification.slices.find((entry) => entry.key === slice) ?? activeClassification.slices[0];
  const allRows = groups.find((entry) => entry.key === activeSlice.group)?.rows ?? [];
  // Meta 0 e nada aplicado (spec 079): o item não aparece, como o prefixado
  // antes da primeira aplicação.
  const rows = (activeSlice.parentClass
    ? allRows.filter((row) => row.label.startsWith(`${activeSlice.parentClass} ·`))
    : allRows
  ).filter((row) => row.currentShare > 0 || (row.targetShare ?? 0) > 0);
  const prefix = activeSlice.parentClass ? `${activeSlice.parentClass} · ` : "";
  const reduceMotion = useReducedMotion();

  return (
    <section id="alocacao" aria-label="Alocação" className="mt-6 scroll-mt-32 space-y-4">
      {/* Abas em dois níveis, uma embaixo da outra (spec 078): o recorte em cima
          e a divisão dele embaixo, menor, cada uma do tamanho do conteúdo. */}
      <div className="flex flex-col items-start gap-2">
        <div
          role="group"
          aria-label="Recorte da alocação"
          className={segmentedRoot({ class: "max-w-full gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" })}
        >
          {CLASSIFICATIONS.map((entry) => {
            const active = entry.key === activeClassification.key;

            return (
              <button
                key={entry.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  void setClassification(entry.key);
                  void setSlice("");
                }}
                className={segmentedItem({ active, class: ["relative shrink-0", active && "bg-transparent"] })}
              >
                {active ? (
                  <motion.span
                    layoutId="allocation-tab"
                    className="absolute inset-0 rounded-lg bg-primary/10"
                    transition={reduceMotion ? { duration: 0 } : SPRING}
                  />
                ) : null}
                <span className="relative z-10">{entry.label}</span>
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Divisão do recorte"
          className={segmentedRoot({ dense: true, class: "max-w-full gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" })}
        >
          {activeClassification.slices.map((entry) => {
            const active = entry.key === activeSlice.key;

            return (
              <button
                key={entry.key}
                type="button"
                aria-pressed={active}
                onClick={() => void setSlice(entry.key)}
                className={segmentedItem({ dense: true, active, class: ["relative shrink-0", active && "bg-transparent"] })}
              >
                {active ? (
                  <motion.span
                    layoutId="allocation-slice"
                    className="absolute inset-0 rounded-md bg-primary/10"
                    transition={reduceMotion ? { duration: 0 } : SPRING}
                  />
                ) : null}
                <span className="relative z-10">{entry.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeSlice.group === "FIXED_INCOME" ? (
        <FixedIncomeDurationChart duration={fixedIncomeDuration} />
      ) : (
        <AllocationBars
          title={activeSlice.chartTitle}
          rows={rows.map((row) => ({
            label: row.label.startsWith(prefix) ? row.label.slice(prefix.length) : row.label,
            currentShare: row.currentShare,
            targetShare: row.targetShare,
          }))}
        />
      )}

      <RebalancePanel rows={rows} />
    </section>
  );
}
