"use client";

import type { TrainingView } from "@/modules/training/application/get-training-view";
import { activityTotals, CATEGORY_LABELS, typeLabel } from "@/modules/training/domain/training";
import { TrainingFilters, useTrainingFilters } from "@/modules/training/ui/training-filters";
import { CATEGORY_COLORS, formatDate, formatDuration, formatInteger, formatKcal, formatKm } from "@/modules/training/ui/training-format";

// Lista de treinos (spec 144), no padrão de Posições: do mais recente ao mais antigo, com os totais do que está
// filtrado. No celular, cada treino vira um cartão.

const dot = (color: string) => <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: color }} />;
const dash = (value: number | null, format: (value: number) => string) => (value === null ? "—" : format(value));

export function TrainingList({ view }: { view: TrainingView }) {
  const filters = useTrainingFilters(view);
  const rows = filters.activities;
  const totals = activityTotals(rows);

  return (
    <>
      <TrainingFilters filters={filters} />

      <section aria-label="Treinos" className="premium-panel mt-6 overflow-hidden rounded-[24px]">
        <header className="flex flex-wrap items-baseline justify-between gap-3 px-5 pt-5 pb-4 sm:px-7">
          <div className="flex items-baseline gap-3">
            <h2 className="text-sm font-semibold tracking-[-0.025em]">Treinos</h2>
            <span className="text-[length:var(--fs-11)] text-muted-foreground" data-testid="training-count">
              {rows.length} de {view.activities.length}
            </span>
          </div>
          <p className="font-mono text-[length:var(--fs-11)] text-muted-foreground" data-testid="training-totals">
            {formatDuration(totals.seconds)} · {formatKcal(totals.kcal)}
            {totals.distanceMeters ? ` · ${formatKm(totals.distanceMeters)}` : ""}
          </p>
        </header>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-xs" data-testid="training-table">
            <thead>
              <tr className="border-y border-border/60 text-left text-[length:var(--fs-9)] tracking-[0.12em] text-muted-foreground uppercase">
                <th className="px-2 py-2.5 pl-7">Data</th>
                <th className="px-2 py-2.5">Treino</th>
                <th className="px-2 py-2.5">Categoria</th>
                <th className="px-2 py-2.5 text-right">Duração</th>
                <th className="px-2 py-2.5 text-right">Distância</th>
                <th className="px-2 py-2.5 text-right">Calorias</th>
                <th className="px-2 py-2.5 pr-7 text-right">FC média / máx</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {rows.map((row) => (
                <tr key={row.id} data-testid="training-row">
                  <td className="px-2 py-3 pl-7 font-mono whitespace-nowrap">
                    {formatDate(row.date)} <span className="text-muted-foreground">{row.time}</span>
                  </td>
                  <td className="px-2 py-3 whitespace-nowrap">{typeLabel(row.typeKey, row.name)}</td>
                  <td className="px-2 py-3 whitespace-nowrap">
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      {dot(CATEGORY_COLORS[row.category])}
                      {CATEGORY_LABELS[row.category]}
                    </span>
                  </td>
                  <td className="px-2 py-3 text-right font-mono whitespace-nowrap">{formatDuration(row.durationSeconds)}</td>
                  <td className="px-2 py-3 text-right font-mono whitespace-nowrap">{dash(row.distanceMeters, formatKm)}</td>
                  <td className="px-2 py-3 text-right font-mono whitespace-nowrap">{dash(row.kcal, formatKcal)}</td>
                  <td className="px-2 py-3 pr-7 text-right font-mono whitespace-nowrap">
                    {dash(row.avgHeartRate, formatInteger)} <span className="text-muted-foreground">/ {dash(row.maxHeartRate, formatInteger)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="divide-y divide-border/50 border-t border-border/60 lg:hidden">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-3 px-5 py-4" data-testid="training-card">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  {dot(CATEGORY_COLORS[row.category])}
                  {typeLabel(row.typeKey, row.name)}
                  <span className="sr-only">{CATEGORY_LABELS[row.category]}</span>
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {formatDate(row.date)} {row.time} · {formatDuration(row.durationSeconds)}
                  {row.distanceMeters ? ` · ${formatKm(row.distanceMeters)}` : ""}
                </span>
              </span>
              <span className="shrink-0 font-mono text-sm">{dash(row.kcal, formatKcal)}</span>
            </li>
          ))}
        </ul>

        {rows.length === 0 ? <p className="px-7 py-10 text-center text-sm text-muted-foreground">Nenhum treino com esses filtros.</p> : null}
      </section>
    </>
  );
}
