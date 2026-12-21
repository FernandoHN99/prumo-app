"use client";

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";

import { Badge } from "@/components/product/badge";
import { field } from "@/components/ui/field";
import { formatCompetence, formatCompetenceLong } from "@/lib/competence";
import { cn } from "@/lib/utils";
import { formatHours, formatHoursInput, OVERTIME_PAY_KINDS, PAY_KIND_PERCENT, type OvertimePayKind } from "@/modules/income/domain/overtime";
import { kindTotal, type AllocationMonth, type KindHours } from "@/modules/income/domain/payslip-hours";
import { cellHours, distributedHours, openHours, overpaidHours, splitMonths, type PaidHoursGrid } from "@/modules/income/ui/paid-hours";

// A aba "Horas extras pagas" do mês (specs 105 e 129). O holerite paga horas de meses de
// trabalho com horas lançadas (aba "Horas lançadas"): sem elas, não há o que pagar.

const GRID = "grid grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))] gap-x-2";

export function PaidHoursPanel({
  paymentMonth,
  candidates,
  grid,
  onCell,
  registeredHours,
  recordedHours,
}: {
  /** A competência do recebimento, se já escolhida. */
  paymentMonth: string;
  /** Os meses de trabalho declarados que podem receber horas deste recebimento. */
  candidates: readonly AllocationMonth[];
  grid: PaidHoursGrid;
  onCell: (month: string, kind: OvertimePayKind, value: string) => void;
  /** Quantas horas este recebimento já tinha registradas ao abrir. */
  registeredHours: number;
  /** O que a transcrição do holerite já guardada mostra pago; nulo sem ela. */
  recordedHours: KindHours | null;
}) {
  const { open: openMonths, paid: paidMonths } = splitMonths(candidates);
  const distributed = distributedHours(candidates, grid);
  const typedInPaid = paidMonths.some((month) => OVERTIME_PAY_KINDS.some((kind) => (grid[month.month]?.[kind] ?? "").trim() !== ""));
  const rowProps = { grid, onCell };
  // A transcrição guardada do holerite diz o que ainda falta pôr num mês.
  const missing = recordedHours ? OVERTIME_PAY_KINDS.filter((kind) => distributed[kind] < recordedHours[kind]) : [];

  return (
    <div className="space-y-4" data-testid="income-paid-hours">
      {registeredHours > 0 ? (
        <p className="text-xs text-muted-foreground" data-testid="paid-hours-registered">
          Este recebimento pagou {formatHours(registeredHours)} em horas extras.
        </p>
      ) : null}

      {missing.length > 0 && recordedHours ? (
        <p className="rounded-xl border border-chart-spent/30 bg-chart-spent/[0.06] px-3 py-2.5 text-xs text-foreground" data-testid="paid-hours-recorded">
          O holerite pagou <span className="font-mono">{formatHours(kindTotal(recordedHours))}</span>. Sem mês de trabalho:{" "}
          {missing.map((kind) => `${formatHours(recordedHours[kind] - distributed[kind])} a ${PAY_KIND_PERCENT[kind]}%`).join(" e ")}.
        </p>
      ) : null}

      {candidates.length === 0 ? (
        <p className="text-xs text-muted-foreground" data-testid="paid-hours-locked">
          {paymentMonth ? `Nenhum mês até ${formatCompetenceLong(paymentMonth)} tem horas lançadas.` : "Escolha o mês."} Só se pagam horas lançadas: preencha a aba Horas lançadas.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border" data-testid="paid-hours-table">
          <div className={cn(GRID, "border-b border-border bg-white/[0.03] px-3 py-2 text-[length:var(--fs-10)] font-semibold tracking-[0.08em] text-muted-foreground uppercase")}>
            <span>Mês de trabalho</span>
            {OVERTIME_PAY_KINDS.map((kind) => (
              <span key={kind} className="text-right">
                {PAY_KIND_PERCENT[kind]}%
              </span>
            ))}
          </div>
          {openMonths.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-foreground" data-testid="paid-hours-none-open">
              Todas as horas lançadas até aqui já foram pagas.
            </p>
          ) : (
            <ul className="divide-y divide-border/60">
              {openMonths.map((month) => (
                <MonthRow key={month.month} month={month} {...rowProps} />
              ))}
            </ul>
          )}
          {paidMonths.length > 0 ? (
            <details className="group border-t border-border/60" data-testid="paid-hours-paid-months" open={typedInPaid || undefined}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[length:var(--fs-10)] font-semibold tracking-[0.08em] text-muted-foreground uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                Meses já pagos ({paidMonths.length})
                <CaretDownIcon aria-hidden="true" size={12} className="transition-transform group-open:rotate-180" />
              </summary>
              <ul className="divide-y divide-border/60 border-t border-border/60">
                {paidMonths.map((month) => (
                  <MonthRow key={month.month} month={month} {...rowProps} />
                ))}
              </ul>
            </details>
          ) : null}
          <div className={cn(GRID, "border-t border-border bg-white/[0.03] px-3 py-2 font-mono text-[length:var(--fs-11)]")} data-testid="paid-hours-totals">
            <span className="font-sans text-[length:var(--fs-10)] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Total</span>
            {OVERTIME_PAY_KINDS.map((kind) => (
              <span
                key={kind}
                data-kind={kind}
                className="text-right text-foreground"
              >
                {formatHoursInput(distributed[kind]) || "0"}
              </span>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}

type RowProps = { month: AllocationMonth; grid: PaidHoursGrid; onCell: (month: string, kind: OvertimePayKind, value: string) => void };

function MonthRow({ month, grid, onCell }: RowProps) {
  const over = overpaidHours(month, grid);

  return (
    <li data-testid="paid-hours-row" data-month={month.month} className={cn(GRID, "items-center px-3 py-2")}>
      <span className="min-w-0 text-xs">
        <span className="block truncate font-medium">
          <span className="sm:hidden">{formatCompetence(month.month)}</span>
          <span className="hidden sm:inline">{formatCompetenceLong(month.month)}</span>
        </span>
        <span className="block text-[length:var(--fs-10)] text-muted-foreground">{formatHours(openHours(month))} em aberto</span>
        {over > 0 ? (
          <Badge tone="accent" className="mt-1" data-testid="paid-hours-over" data-hours={over}>
            +{formatHours(over)} além do lançado
          </Badge>
        ) : null}
      </span>
      {OVERTIME_PAY_KINDS.map((kind) => {
        const bad = Number.isNaN(cellHours(grid[month.month]?.[kind]));

        return (
          <input
            key={kind}
            aria-label={`${formatCompetenceLong(month.month)}: horas a ${PAY_KIND_PERCENT[kind]}%`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={grid[month.month]?.[kind] ?? ""}
            aria-invalid={bad || undefined}
            onChange={(event) => onCell(month.month, kind, event.target.value)}
            className={cn(field({ size: "compact" }), "h-9 text-right font-mono tabular-nums pointer-coarse:h-10", bad && "border-destructive")}
          />
        );
      })}
    </li>
  );
}
