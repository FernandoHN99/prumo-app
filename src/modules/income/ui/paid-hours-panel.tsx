"use client";

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";

import { Badge } from "@/components/product/badge";
import { field } from "@/components/ui/field";
import { formatCompetence, formatCompetenceLong } from "@/lib/competence";
import { cn } from "@/lib/utils";
import { formatHours, formatHoursInput, OVERTIME_PAY_KINDS, PAY_KIND_PERCENT, type OvertimePayKind } from "@/modules/income/domain/overtime";
import type { OvertimeLine } from "@/modules/income/domain/payslip-document";
import { kindTotal, type AllocationMonth, type KindHours } from "@/modules/income/domain/payslip-hours";
import { cellHours, distributedHours, openHours, overpaidHours, splitMonths, type PaidHoursGrid } from "@/modules/income/ui/paid-hours";

// A aba "Horas extras pagas" do mês (specs 105 e 129). O holerite paga horas de meses de
// trabalho com horas lançadas (aba "Horas lançadas"): sem elas, não há o que pagar.
// Com um holerite lido, a tabela já vem preenchida pela sugestão e o usuário ajusta. O que o holerite
// pagou além do lançado fica no mês esperado, marcado como "além do lançado": nada se perde.

const GRID = "grid grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))] gap-x-2";

export function PaidHoursPanel({
  paymentMonth,
  candidates,
  grid,
  onCell,
  pdfHours,
  unknown,
  registeredHours,
  recordedHours,
}: {
  /** A competência do recebimento, se já escolhida. */
  paymentMonth: string;
  /** Os meses de trabalho declarados que podem receber horas deste recebimento. */
  candidates: readonly AllocationMonth[];
  grid: PaidHoursGrid;
  onCell: (month: string, kind: OvertimePayKind, value: string) => void;
  /** As horas que o holerite lido pagou por adicional; nulo sem holerite. */
  pdfHours: KindHours | null;
  /** Linhas de hora extra do holerite cujo adicional não deu para saber. */
  unknown: readonly OvertimeLine[];
  /** Quantas horas este recebimento já tinha registradas ao abrir. */
  registeredHours: number;
  /** O que a transcrição do holerite já guardada mostra pago; nulo sem ela. */
  recordedHours: KindHours | null;
}) {
  const { open: openMonths, paid: paidMonths } = splitMonths(candidates);
  const distributed = distributedHours(candidates, grid);
  const paid = pdfHours ? kindTotal(pdfHours) : 0;
  const leftover = pdfHours ? OVERTIME_PAY_KINDS.filter((kind) => distributed[kind] < pdfHours[kind]) : [];
  const typedInPaid = paidMonths.some((month) => OVERTIME_PAY_KINDS.some((kind) => (grid[month.month]?.[kind] ?? "").trim() !== ""));
  const rowProps = { grid, onCell };
  // Sem holerite lido agora, a transcrição guardada diz o que ainda falta pôr num mês.
  const missing = !pdfHours && recordedHours ? OVERTIME_PAY_KINDS.filter((kind) => distributed[kind] < recordedHours[kind]) : [];

  return (
    <div className="space-y-4" data-testid="income-paid-hours">
      {paid > 0 && pdfHours ? (
        <p className="text-xs text-muted-foreground" data-testid="paid-hours-summary">
          O holerite pagou <span className="font-mono text-foreground">{formatHours(paid)}</span>:{" "}
          {OVERTIME_PAY_KINDS.filter((kind) => pdfHours[kind] > 0).map((kind) => `${formatHours(pdfHours[kind])} a ${PAY_KIND_PERCENT[kind]}%`).join(" e ")}. Diga de que meses são.
        </p>
      ) : null}

      {unknown.length > 0 ? (
        <p role="alert" className="text-xs text-destructive">
          Não consegui saber o adicional de {unknown.map((line) => `${line.description} (${formatHours(line.hours)})`).join(", ")}: essas horas não entram. Declare-as à mão.
        </p>
      ) : null}

      {registeredHours > 0 && paid === 0 ? (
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
          {paid > 0 ? " O que o holerite pagou fica guardado na transcrição dele, sem mês." : ""}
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
            <span className="font-sans text-[length:var(--fs-10)] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{pdfHours ? "Distribuído" : "Total"}</span>
            {OVERTIME_PAY_KINDS.map((kind) => (
              <span
                key={kind}
                data-kind={kind}
                className={cn("text-right", pdfHours ? (distributed[kind] > pdfHours[kind] ? "text-destructive" : distributed[kind] < pdfHours[kind] ? "text-chart-spent" : "text-primary") : "text-foreground")}
              >
                {pdfHours ? `${formatHoursInput(distributed[kind]) || "0"} / ${formatHoursInput(pdfHours[kind]) || "0"}` : formatHoursInput(distributed[kind]) || "0"}
              </span>
            ))}
          </div>
        </div>
      )}

      {pdfHours && leftover.length > 0 && !OVERTIME_PAY_KINDS.some((kind) => distributed[kind] > pdfHours[kind]) ? (
        <p className="text-xs text-muted-foreground" data-testid="paid-hours-leftover">
          {leftover.map((kind) => `${formatHours(pdfHours[kind] - distributed[kind])} a ${PAY_KIND_PERCENT[kind]}%`).join(" e ")} ficam sem mês de trabalho. Ponha-as num mês: se passarem do lançado, ficam como pagas além do lançado.
        </p>
      ) : null}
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
