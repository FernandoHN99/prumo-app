"use client";

import { useState } from "react";

import { filterBadge } from "@/components/product/page-controls";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { addDays, coveredRange, CATEGORIES, CATEGORY_LABELS, weekStart, type DateRange, type TrainingActivityRecord, type TrainingCategory } from "@/modules/training/domain/training";

// Filtros das duas telas de Treinos (spec 144): período em semanas inteiras e categorias (nenhuma marcada = todas).

const PERIODS = [
  { key: "4s", label: "4 sem", weeks: 4 },
  { key: "12s", label: "12 sem", weeks: 12 },
  { key: "26s", label: "6M", weeks: 26 },
  { key: "all", label: "Tudo", weeks: null },
] as const;

export type PeriodKey = (typeof PERIODS)[number]["key"];

export function useTrainingFilters(view: { today: string; syncedOn: string | null; days: { date: string }[]; activities: TrainingActivityRecord[] }) {
  const [period, setPeriod] = useState<PeriodKey>("12s");
  const [categories, setCategories] = useState<TrainingCategory[]>([]);

  const covered = coveredRange(view.days, view.activities, view.syncedOn, view.today);
  const weeks = PERIODS.find((candidate) => candidate.key === period)!.weeks;
  const from = weeks === null ? covered.from : addDays(weekStart(covered.to), -7 * (weeks - 1));
  const range: DateRange = { from: from < covered.from ? covered.from : from, to: covered.to };
  const present = CATEGORIES.filter((category) => view.activities.some((activity) => activity.category === category));
  const activities = view.activities.filter(
    (activity) => activity.date >= range.from && activity.date <= range.to && (categories.length === 0 || categories.includes(activity.category)),
  );

  const toggle = (category: TrainingCategory) =>
    setCategories((current) => (current.includes(category) ? current.filter((item) => item !== category) : [...current, category]));

  return { period, setPeriod, categories, toggle, range, present, activities };
}

export function TrainingFilters({ filters }: { filters: ReturnType<typeof useTrainingFilters> }) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Filtros">
      {filters.present.map((category) => (
        <button
          key={category}
          type="button"
          aria-pressed={filters.categories.includes(category)}
          onClick={() => filters.toggle(category)}
          className={filterBadge({ active: filters.categories.includes(category) })}
        >
          {CATEGORY_LABELS[category]}
        </button>
      ))}
      <div className={`${segmentedRoot({ dense: true })} sm:ml-auto`} role="group" aria-label="Período">
        {PERIODS.map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={filters.period === option.key}
            onClick={() => filters.setPeriod(option.key)}
            className={segmentedItem({ dense: true, active: filters.period === option.key })}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
