"use client";

import { createColumnHelper, createSortedRowModel, rowSortingFeature, tableFeatures, useTable } from "@tanstack/react-table";
import { parseAsString, useQueryState } from "nuqs";
import { Fragment, useMemo } from "react";
import { tv } from "tailwind-variants";

import { ColumnPicker, useVisibleColumns } from "@/components/product/column-picker";
import { InfoHint } from "@/components/product/info-hint";
import { SortButton, tableHeadRow } from "@/components/product/table-parts";
import { cn } from "@/lib/utils";
import { formatMonth } from "@/modules/portfolio/presentation/portfolio-format";
import { spreadOf, type NumericField, type RecoveryDayRecord, type RecoveryMetric, type Spread } from "@/modules/recovery/domain/recovery";
import { formatWeekday } from "@/modules/recovery/ui/recovery-format";
import { formatDay, formatDuration, formatInteger } from "@/modules/training/ui/training-format";

// Os dias do período (spec 147), no padrão de Posições: cabeçalho que ordena, ordem no endereço e médias no rodapé, cada
// uma embaixo da sua coluna. Em ordem de data, os meses separam os dias. O traço sob o número situa o dia entre o menor e
// o maior valor do período. Quem usa escolhe as colunas.

type ColumnId = "sono" | "nota" | "hrv" | "repouso" | "fc" | "bateria" | "estresse";
/** `name` é o rótulo no seletor de colunas, quando o cabeçalho sozinho não basta. */
type Column = { header: string; name?: string; short: string; field: NumericField; unit?: string; metric?: RecoveryMetric };

const COLUMNS: Record<ColumnId, Column> = {
  sono: { header: "Sono", short: "Sono", field: "sleepSeconds", metric: "sleepSeconds" },
  nota: { header: "Nota", name: "Nota do sono", short: "Nota", field: "sleepScore" },
  hrv: { header: "HRV", short: "HRV", field: "hrvMs", unit: "ms", metric: "hrvMs" },
  repouso: { header: "FC repouso", short: "Repouso", field: "restingHeartRate", unit: "bpm", metric: "restingHeartRate" },
  fc: { header: "FC mín / máx", short: "Mín/máx", field: "maxHeartRate" },
  bateria: { header: "Body Battery", short: "Bateria", field: "wakeBattery", metric: "wakeBattery" },
  estresse: { header: "Estresse", short: "Estresse", field: "stress", metric: "stress" },
};
const COLUMN_IDS = Object.keys(COLUMNS) as ColumnId[];

const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() });
const helper = createColumnHelper<typeof features, RecoveryDayRecord>();
const dateColumn = helper.accessor("date", { id: "data", header: "Data" });
const valueColumns = COLUMN_IDS.map((id) =>
  helper.accessor((row: RecoveryDayRecord) => row[COLUMNS[id].field] ?? undefined, { id, header: COLUMNS[id].header, sortUndefined: "last" }),
);

const show = (field: NumericField, value: number) => (field === "sleepSeconds" ? formatDuration(value) : formatInteger(value));

type Row = { month: string; days: RecoveryDayRecord[] };

function byMonth(rows: RecoveryDayRecord[]): Row[] {
  const groups: Row[] = [];
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    if (groups.at(-1)?.month === month) groups.at(-1)!.days.push(row);
    else groups.push({ month, days: [row] });
  }
  return groups;
}

export function RecoveryTable({ days, metric }: { days: RecoveryDayRecord[]; metric: RecoveryMetric }) {
  const columns = useVisibleColumns("recuperacao", COLUMN_IDS);
  const { visible } = columns;
  const [order, setOrder] = useQueryState("ordem", parseAsString.withDefault("data.desc").withOptions({ clearOnDefault: true }));
  const [id, direction] = order.split(".");
  // A ordem por uma coluna escondida volta para a data.
  const sorting = id === "data" || visible.some((column) => column === id) ? [{ id, desc: direction !== "asc" }] : [{ id: "data", desc: true }];
  const tableColumns = useMemo(() => helper.columns([dateColumn, ...valueColumns.filter((_, index) => visible.includes(COLUMN_IDS[index]))]), [visible]);
  const table = useTable({
    features,
    columns: tableColumns,
    data: days,
    state: { sorting },
    onSortingChange: (updater) => {
      const [first] = typeof updater === "function" ? updater(sorting) : updater;
      void setOrder(first ? `${first.id}.${first.desc ? "desc" : "asc"}` : null);
    },
  });
  const rows = table.getRowModel().rows.map((row) => row.original);
  const months = sorting[0].id === "data" ? byMonth(rows) : [{ month: "", days: rows }];
  const grouped = months.length > 1;
  const spreads = Object.fromEntries(COLUMN_IDS.map((column) => [column, spreadOf(days, COLUMNS[column].field)])) as Record<ColumnId, Spread | null>;
  const lowest = spreadOf(days, "minHeartRate");
  const count = (total: number) => `${total} ${total === 1 ? "dia" : "dias"}`;
  // A coluna da métrica do gráfico acompanha a escolha feita nele.
  const tint = (column: ColumnId) => COLUMNS[column].metric === metric && "bg-primary/[0.035]";

  return (
    <section aria-label="Dia a dia" className="premium-panel mt-6 overflow-hidden rounded-[24px]">
      <div className="flex items-center justify-between gap-3 border-b border-border/60 py-3 pr-4 pl-5 sm:pr-5 sm:pl-6">
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <div className="whitespace-nowrap sm:flex sm:items-baseline sm:gap-2">
            <h2 className="text-sm font-semibold tracking-[-0.02em]">Dia a dia</h2>
            <p className="text-[length:var(--fs-11)] text-muted-foreground" data-testid="recovery-count">
              {count(rows.length)}
            </p>
          </div>
          <InfoHint label="Como ler a tabela" hover inherit>
            Embaixo de cada número, o ponto mostra onde o dia ficou entre o menor e o maior valor do período escolhido. O risco é a média.
          </InfoHint>
        </div>
        <ColumnPicker columns={{ ...columns, all: COLUMN_IDS }} labelOf={(column) => COLUMNS[column].name ?? COLUMNS[column].header} testId="recovery-columns" />
      </div>

      {rows.length === 0 ? <p className="px-6 py-10 text-center text-sm text-muted-foreground">Nenhum dia com dado nesse período.</p> : null}

      <div className={cn("hidden overflow-x-auto", rows.length > 0 && "lg:block")}>
        <table className="w-full border-collapse text-left" data-testid="recovery-table">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className={tableHeadRow()}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const isDate = header.column.id === "data";
                  return (
                    <th
                      key={header.id}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
                      className={cn("px-2 py-3 whitespace-nowrap first:pl-6 last:pr-5 xl:last:pr-6 xl:px-4", !isDate && tint(header.column.id as ColumnId))}
                    >
                      <SortButton sorted={sorted} align={isDate ? "left" : "right"} onClick={header.column.getToggleSortingHandler()}>
                        <table.FlexRender header={header} />
                      </SortButton>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border/55">
            {months.map((group) => (
              <Fragment key={group.month}>
                {grouped ? (
                  <tr className="bg-white/[0.02] text-xs" data-testid="recovery-month">
                    <th scope="rowgroup" className="py-2.5 pr-2 pl-6 text-left font-semibold whitespace-nowrap">
                      {monthName(group.month)} <span className="ml-1 hidden text-[length:var(--fs-10)] font-normal text-muted-foreground xl:inline">{count(group.days.length)}</span>
                    </th>
                    {visible.map((column) => (
                      <td key={column} className={cn("px-2 py-2.5 text-right font-mono whitespace-nowrap text-muted-foreground last:pr-5 xl:px-4 xl:last:pr-6", tint(column))}>
                        <Average column={column} spread={spreadOf(group.days, COLUMNS[column].field)} lowest={spreadOf(group.days, "minHeartRate")} />
                      </td>
                    ))}
                  </tr>
                ) : null}
                {group.days.map((row) => (
                  <tr key={row.date} data-testid="recovery-row" className="transition-colors hover:bg-white/[0.018]">
                    <td className="py-3 pr-2 pl-6 whitespace-nowrap">
                      <span className="font-mono text-sm font-medium">{formatDay(row.date)}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{formatWeekday(row.date)}</span>
                    </td>
                    {visible.map((column) => (
                      <td key={column} className={cn("px-2 py-3 text-right last:pr-5 xl:px-4 xl:last:pr-6", tint(column))}>
                        <Value row={row} column={column} spread={spreads[column]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border/70" data-testid="recovery-averages">
              <th scope="row" className="py-4 pr-2 pl-6 text-left text-xs font-normal whitespace-nowrap text-muted-foreground">
                Média do período
                <span className="mt-1 block text-[length:var(--fs-10)]">menor a maior</span>
              </th>
              {visible.map((column) => {
                const spread = spreads[column];
                return (
                  <td key={column} className={cn("px-2 py-4 text-right font-mono text-sm whitespace-nowrap last:pr-5 xl:px-4 xl:last:pr-6", tint(column))}>
                    <Average column={column} spread={spread} lowest={lowest} />
                    <span className="mt-1 block text-[length:var(--fs-10)] text-muted-foreground">
                      {spread ? `${show(COLUMNS[column].field, column === "fc" && lowest ? lowest.min : spread.min)} a ${show(COLUMNS[column].field, spread.max)}` : "—"}
                    </span>
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="lg:hidden">
        {months.map((group) => (
          <Fragment key={group.month}>
            {grouped ? (
              <p className="border-b border-border/55 bg-white/[0.02] px-5 py-2.5 text-xs font-semibold">
                {monthName(group.month)} <span className="ml-1 text-[length:var(--fs-10)] font-normal text-muted-foreground">{count(group.days.length)}</span>
              </p>
            ) : null}
            <ul className="divide-y divide-border/55 border-b border-border/55">
              {group.days.map((row) => (
                <DayCard key={row.date} row={row} visible={visible} spreads={spreads} />
              ))}
            </ul>
          </Fragment>
        ))}
        {rows.length > 0 ? (
          <div className="px-5 py-4" data-testid="recovery-averages-mobile">
            <p className="text-xs text-muted-foreground">Média do período</p>
            <dl className="mt-2.5 grid grid-cols-3 gap-3 min-[360px]:grid-cols-4">
              {visible.map((column) => (
                <div key={column} className="min-w-0">
                  <dt className="truncate text-[length:var(--fs-10)] text-muted-foreground">{COLUMNS[column].short}</dt>
                  <dd className="mt-0.5 font-mono text-sm">
                    <Average column={column} spread={spreads[column]} lowest={lowest} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </div>
    </section>
  );
}

const monthName = (month: string) => formatMonth(new Date(`${month}-01T00:00:00Z`));

const dayGrid = tv({
  base: "mt-3 grid grid-cols-3 gap-3",
  variants: { columns: { 3: "", 4: "min-[360px]:grid-cols-4", 5: "min-[360px]:grid-cols-5" } },
});

/** No celular, o sono fica ao lado da data e o resto numa linha só. */
function DayCard({ row, visible, spreads }: { row: RecoveryDayRecord; visible: readonly ColumnId[]; spreads: Record<ColumnId, Spread | null> }) {
  const rest = visible.filter((column) => column !== "sono" && column !== "nota");

  return (
    <li className="px-5 py-3.5" data-testid="recovery-card">
      <div className="flex items-baseline justify-between gap-3">
        <p>
          <span className="font-mono text-sm font-medium">{formatDay(row.date)}</span>
          <span className="ml-2 text-xs text-muted-foreground">{formatWeekday(row.date)}</span>
        </p>
        <p className="font-mono text-sm">
          {visible.includes("sono") ? (
            <>
              {row.sleepSeconds === null ? "—" : formatDuration(row.sleepSeconds)}
              <span className="sr-only"> de sono</span>
            </>
          ) : null}
          {visible.includes("nota") && row.sleepScore !== null ? <span className="ml-2 font-sans text-xs text-muted-foreground">nota {row.sleepScore}</span> : null}
        </p>
      </div>
      {rest.length ? (
        <dl className={dayGrid({ columns: Math.max(rest.length, 3) as 3 | 4 | 5 })}>
          {rest.map((column) => (
            <div key={column} className="min-w-0">
              <dt className="truncate text-[length:var(--fs-10)] text-muted-foreground">{COLUMNS[column].short}</dt>
              <dd className="mt-0.5">
                <Value row={row} column={column} spread={spreads[column]} compact />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  );
}

function Average({ column, spread, lowest }: { column: ColumnId; spread: Spread | null; lowest: Spread | null }) {
  if (!spread) return "—";
  if (column === "fc") return `${lowest ? formatInteger(lowest.average) : "—"}/${formatInteger(spread.average)}`;
  return show(COLUMNS[column].field, spread.average);
}

function Value({ row, column, spread, compact = false }: { row: RecoveryDayRecord; column: ColumnId; spread: Spread | null; compact?: boolean }) {
  const { field, unit } = COLUMNS[column];
  const value = row[field];
  const text = cn("font-mono whitespace-nowrap", compact ? "text-xs" : "text-sm");
  if (value === null) return <span className={cn(text, "text-muted-foreground/50")}>—</span>;
  if (column === "fc") {
    return (
      <span className={text}>
        {row.minHeartRate ?? "—"}
        <span className="text-muted-foreground">
          {compact ? "/" : " / "}
          {value}
        </span>
      </span>
    );
  }

  return (
    <>
      <span className={text}>
        {show(field, value)}
        {unit && !compact ? <span className="ml-1 hidden text-[length:var(--fs-10)] text-muted-foreground xl:inline">{unit}</span> : null}
      </span>
      {spread && spread.max > spread.min ? <Track value={value} spread={spread} compact={compact} /> : null}
    </>
  );
}

/** Onde o dia ficou entre o menor e o maior valor do período. Só desenho: o número está escrito acima. */
function Track({ value, spread, compact }: { value: number; spread: Spread; compact: boolean }) {
  const at = (point: number) => `${((point - spread.min) / (spread.max - spread.min)) * 100}%`;

  return (
    <span aria-hidden="true" className={cn("relative mt-1.5 block h-0.5 rounded-full bg-white/[0.08]", compact ? "w-full max-w-16" : "ml-auto w-12 xl:w-16")}>
      <span className="absolute -top-[3px] h-2 w-px bg-muted-foreground/60" style={{ left: at(spread.average) }} />
      <span className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" style={{ left: at(value) }} />
    </span>
  );
}
