"use client";

import { createColumnHelper, createSortedRowModel, rowSortingFeature, tableFeatures, useTable } from "@tanstack/react-table";
import { parseAsString, useQueryState } from "nuqs";

import { FooterValue, SortButton, tableHeadRow } from "@/components/product/table-parts";
import { cn } from "@/lib/utils";
import type { TrainingView } from "@/modules/training/application/get-training-view";
import { activityTotals, CATEGORY_LABELS, mainZone, typeLabel, type TrainingActivityRecord } from "@/modules/training/domain/training";
import { ZoneStrip } from "@/modules/training/ui/heart-zones";
import { TrainingFilters, useTrainingFilters } from "@/modules/training/ui/training-filters";
import { CATEGORY_COLORS, formatDate, formatDuration, formatInteger, formatKcal, formatKm } from "@/modules/training/ui/training-format";

// Lista de treinos (spec 144), no padrão de Posições: cabeçalho que ordena, ordem no endereço e totais do que está
// filtrado no rodapé. No celular, cada treino vira um cartão, na mesma ordem.

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
const helper = createColumnHelper<typeof features, TrainingActivityRecord>();

const columns = helper.columns([
  helper.accessor((row) => `${row.date} ${row.time}`, { id: "data", header: "Data" }),
  helper.accessor((row) => typeLabel(row.typeKey, row.name), { id: "treino", header: "Treino" }),
  helper.accessor((row) => CATEGORY_LABELS[row.category], { id: "categoria", header: "Categoria" }),
  helper.accessor("durationSeconds", { id: "duracao", header: "Duração" }),
  helper.accessor((row) => row.distanceMeters ?? undefined, { id: "distancia", header: "Distância", sortUndefined: "last" }),
  helper.accessor((row) => row.kcal ?? undefined, { id: "calorias", header: "Calorias", sortUndefined: "last" }),
  helper.accessor((row) => row.avgHeartRate ?? undefined, { id: "fc", header: "FC média / máx", sortUndefined: "last" }),
  helper.accessor((row) => mainZone(row.zoneSeconds) ?? undefined, { id: "zona", header: "Zona principal", sortUndefined: "last" }),
]);

const LEFT_COLUMNS: ReadonlySet<string> = new Set(["data", "treino", "categoria"]);
const DEFAULT_ORDER = "data.desc";

function parseSorting(value: string) {
  const [id, direction] = value.split(".");
  return columns.some((column) => column.id === id) ? [{ id, desc: direction !== "asc" }] : [{ id: "data", desc: true }];
}

const dot = (color: string) => <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: color }} />;
const dash = (value: number | null, format: (value: number) => string) => (value === null ? "—" : format(value));

export function TrainingList({ view }: { view: TrainingView }) {
  const filters = useTrainingFilters(view);
  const [order, setOrder] = useQueryState("ordem", parseAsString.withDefault(DEFAULT_ORDER).withOptions({ clearOnDefault: true }));
  const sorting = parseSorting(order);
  const table = useTable({
    features,
    columns,
    data: filters.activities,
    state: { sorting },
    onSortingChange: (updater) => {
      const [first] = typeof updater === "function" ? updater(sorting) : updater;
      void setOrder(first ? `${first.id}.${first.desc ? "desc" : "asc"}` : null);
    },
  });
  const rows = table.getRowModel().rows.map((row) => row.original);
  const totals = activityTotals(rows);

  return (
    <>
      <TrainingFilters filters={filters} />

      <section aria-label="Treinos" className="premium-panel mt-5 overflow-hidden rounded-[24px]">
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full border-collapse text-left text-xs" data-testid="training-table">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className={tableHeadRow()}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    return (
                      <th key={header.id} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"} className="px-4 py-3 first:pl-6 last:pr-6">
                        <SortButton sorted={sorted} align={LEFT_COLUMNS.has(header.column.id) ? "left" : "right"} onClick={header.column.getToggleSortingHandler()}>
                          <table.FlexRender header={header} />
                        </SortButton>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border/55">
              {rows.map((row) => (
                <tr key={row.id} data-testid="training-row" className="transition-colors hover:bg-white/[0.018]">
                  <td className="py-4 pr-4 pl-6 font-mono whitespace-nowrap">
                    {formatDate(row.date)} <span className="text-muted-foreground">{row.time}</span>
                  </td>
                  <td className="px-4 py-4 text-sm font-medium whitespace-nowrap">{typeLabel(row.typeKey, row.name)}</td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <span className="inline-flex items-center gap-2 text-muted-foreground">
                      {dot(CATEGORY_COLORS[row.category])}
                      {CATEGORY_LABELS[row.category]}
                    </span>
                  </td>
                  <NumberCell>{formatDuration(row.durationSeconds)}</NumberCell>
                  <NumberCell>{dash(row.distanceMeters, formatKm)}</NumberCell>
                  <NumberCell>{dash(row.kcal, formatKcal)}</NumberCell>
                  <NumberCell>
                    {dash(row.avgHeartRate, formatInteger)} <span className="text-muted-foreground">/ {dash(row.maxHeartRate, formatInteger)}</span>
                  </NumberCell>
                  <NumberCell className="pr-6">
                    <ZoneStrip zones={row.zoneSeconds} />
                  </NumberCell>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="divide-y divide-border/55 lg:hidden">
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
                  {mainZone(row.zoneSeconds) === null ? "" : ` · Zona ${mainZone(row.zoneSeconds)! + 1}`}
                </span>
              </span>
              <span className="shrink-0 font-mono text-sm">{dash(row.kcal, formatKcal)}</span>
            </li>
          ))}
        </ul>

        {rows.length === 0 ? <p className="px-6 py-10 text-center text-sm text-muted-foreground">Nenhum treino corresponde aos filtros.</p> : null}

        <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border/70 px-5 py-4 text-xs sm:px-6" data-testid="training-totals">
          <span className="text-muted-foreground" data-testid="training-count">
            {rows.length} de {view.activities.length} treinos
          </span>
          <FooterValue label="Tempo" value={formatDuration(totals.seconds)} />
          <FooterValue label="Calorias" value={formatKcal(totals.kcal)} />
          {totals.distanceMeters ? <FooterValue label="Distância" value={formatKm(totals.distanceMeters)} /> : null}
        </footer>
      </section>
    </>
  );
}

function NumberCell({ className, children }: { className?: string; children: React.ReactNode }) {
  return <td className={cn("px-4 py-4 text-right font-mono whitespace-nowrap", className)}>{children}</td>;
}
