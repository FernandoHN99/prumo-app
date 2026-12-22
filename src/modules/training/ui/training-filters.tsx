"use client";

import { XIcon } from "@phosphor-icons/react/dist/ssr";
import { parseAsArrayOf, parseAsString, useQueryStates } from "nuqs";

import { PeriodFilter } from "@/components/product/period-filter";
import { presetRange, type PeriodPreset, type PeriodRange } from "@/lib/period-presets";
import { isDateOnly } from "@/modules/diet/domain/dates";
import { MultiSelectFilter } from "@/modules/portfolio/ui/multi-select-filter";
import { PositionsFilterSheet, type FilterGroup } from "@/modules/portfolio/ui/positions-filter-sheet";
import type { TrainingView } from "@/modules/training/application/get-training-view";
import { CATEGORIES, CATEGORY_LABELS, coveredRange, inRange, typeLabel, type TrainingCategory } from "@/modules/training/domain/training";

// Filtros das duas telas de Treinos (spec 144), nas peças do app: o período da Dieta (`PeriodFilter`) e, como em Posições
// e Gastos familiares, listas no computador e uma folha de baixo no celular. Ficam no endereço da página.

const PRESETS: readonly PeriodPreset[] = [
  { key: "1m", label: "1M", months: 1 },
  { key: "3m", label: "3M", months: 3 },
  { key: "6m", label: "6M", months: 6 },
  { key: "12m", label: "12M", months: 12 },
  { key: "all", label: "Tudo", months: "all" },
];
const DEFAULT_MONTHS = 3;

const list = parseAsArrayOf(parseAsString).withDefault([]);
const isCategory = (value: string): value is TrainingCategory => (CATEGORIES as readonly string[]).includes(value);

export function useTrainingFilters(view: TrainingView) {
  const [query, setQuery] = useQueryStates({ de: parseAsString, ate: parseAsString, categoria: list, treino: list }, { clearOnDefault: true });

  const covered = coveredRange(view.days, view.activities, view.syncedOn, view.today);
  const initial = presetRange(DEFAULT_MONTHS, covered.from, covered.to);
  // O endereço pode trazer qualquer texto: só vale uma data que esteja no trecho lido da Garmin.
  const dateOf = (value: string | null, fallback: string) => (value && isDateOnly(value) && inRange(value, covered) ? value : fallback);
  const to = dateOf(query.ate, initial.to);
  const from = dateOf(query.de, initial.from);
  const range: PeriodRange = { from: from > to ? to : from, to };

  const categories = query.categoria.filter(isCategory);
  const nameOf = (activity: TrainingView["activities"][number]) => typeLabel(activity.typeKey, activity.name);
  const inCategory = view.activities.filter((activity) => categories.length === 0 || categories.includes(activity.category));
  // Em cascata, como em Posições: o tipo só oferece o que existe nas categorias escolhidas.
  const types = [...new Set(inCategory.map(nameOf))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const selectedTypes = query.treino.filter((type) => types.includes(type));
  const activities = inCategory.filter((activity) => inRange(activity.date, range) && (selectedTypes.length === 0 || selectedTypes.includes(nameOf(activity))));

  const groups: FilterGroup[] = [
    {
      key: "categoria",
      label: "Categoria",
      options: CATEGORIES.filter((category) => view.activities.some((activity) => activity.category === category)),
      selected: categories,
      onChange: (next) => void setQuery({ categoria: next }),
      formatOption: (value) => (isCategory(value) ? CATEGORY_LABELS[value] : value),
    },
    { key: "treino", label: "Treino", options: types, selected: selectedTypes, onChange: (next) => void setQuery({ treino: next }) },
  ];

  return {
    covered,
    range,
    setRange: (next: PeriodRange) =>
      void setQuery(next.from === initial.from && next.to === initial.to ? { de: null, ate: null } : { de: next.from, ate: next.to }),
    groups,
    filtering: categories.length + selectedTypes.length > 0,
    clear: () => void setQuery({ categoria: null, treino: null }),
    activities,
  };
}

export function TrainingFilters({ filters }: { filters: ReturnType<typeof useTrainingFilters> }) {
  const { groups, activities, clear, filtering } = filters;

  return (
    <PeriodFilter value={filters.range} onChange={filters.setRange} min={filters.covered.from} max={filters.covered.to} presets={PRESETS} testId="training-period">
      <PositionsFilterSheet
        className="order-last ml-auto sm:hidden"
        testId="training-filter-sheet"
        groups={groups}
        resultCount={activities.length}
        resultLabel={(total) => `Ver ${total} ${total === 1 ? "treino" : "treinos"}`}
        onClear={clear}
      />
      <div className="hidden sm:contents">
        {groups.map((group) => (
          <MultiSelectFilter key={group.key} label={group.label} options={group.options} selected={group.selected} onChange={group.onChange} formatOption={group.formatOption} />
        ))}
        {filtering ? (
          <button
            type="button"
            onClick={clear}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[length:var(--fs-11)] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <XIcon aria-hidden="true" size={12} weight="bold" />
            Limpar filtros
          </button>
        ) : null}
      </div>
    </PeriodFilter>
  );
}
