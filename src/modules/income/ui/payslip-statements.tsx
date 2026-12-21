"use client";

import { CaretDownIcon, ReceiptIcon, TrashIcon } from "@phosphor-icons/react/dist/ssr";
import { useId, useState } from "react";

import { formatAmountInput, formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { columnSum, PAYSLIP_COLUMN_LABELS, PAYSLIP_COLUMNS, type PayslipStatement } from "@/modules/income/domain/payslip-statement";

// O holerite linha a linha no formulário do mês (spec 131): só consulta. O que a leitura do PDF trouxe entra ao
// salvar; excluir também só vale ao salvar.

/** `month`: o mês do holerite lido e ainda não gravado. */
export type StatementDraft = PayslipStatement & { key: string; saved: boolean; month?: string };

/** O que a ação de salvar recebe: valores como texto, como o resto do formulário. */
export function statementPayload({ earningsCents, deductionsCents, netCents, lines, employer, reference, paymentDate, sourceName }: StatementDraft) {
  const text = (cents: number | null) => (cents === null ? null : formatAmountInput(cents));
  return {
    employer,
    reference,
    paymentDate,
    sourceName,
    earningsTotal: text(earningsCents),
    deductionsTotal: text(deductionsCents),
    netTotal: text(netCents),
    lines: lines.map(({ amountCents, ...line }) => ({ ...line, amount: formatAmountInput(amountCents) })),
  };
}

export function PayslipStatements({ statements, onRemove }: { statements: readonly StatementDraft[]; onRemove: (statement: StatementDraft) => void }) {
  if (statements.length === 0) return null;

  return (
    <fieldset className="min-w-0" data-testid="payslip-statements">
      <legend className="mb-2 text-[length:var(--fs-11)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Holerite linha a linha</legend>
      <ul className="space-y-2">
        {statements.map((statement) => (
          <Statement key={statement.key} statement={statement} onRemove={() => onRemove(statement)} />
        ))}
      </ul>
    </fieldset>
  );
}

function Statement({ statement, onRemove }: { statement: StatementDraft; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const title = statement.employer ?? statement.sourceName ?? "Holerite";
  const net = statement.netCents;

  return (
    <li data-testid="payslip-statement" className="rounded-xl border border-border bg-background/30 text-xs">
      <div className="flex items-center gap-1 pr-1.5">
        <button
          type="button"
          aria-label={`Linhas do holerite de ${title}`}
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => setOpen((current) => !current)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ReceiptIcon aria-hidden="true" className="shrink-0 text-primary" size={15} weight="duotone" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-medium break-words text-foreground">{title}</span>
            <span className="block text-[length:var(--fs-11)] text-muted-foreground">
              {statement.lines.length} {statement.lines.length === 1 ? "linha" : "linhas"}
              {statement.saved ? "" : " · entra ao salvar"}
            </span>
          </span>
          {net !== null ? (
            <span className="shrink-0 text-right">
              <span className="block text-[length:var(--fs-10)] text-muted-foreground">Líquido</span>
              <span className="block font-mono tabular-nums">{formatCents(net)}</span>
            </span>
          ) : null}
          <CaretDownIcon aria-hidden="true" className={cn("shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} size={12} weight="bold" />
        </button>
        <button type="button" aria-label={`Remover o holerite linha a linha de ${title}`} onClick={onRemove} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50">
          <TrashIcon aria-hidden="true" size={13} />
        </button>
      </div>

      <div id={panel} hidden={!open} className="space-y-3 border-t border-border/70 px-3 py-3">
        {PAYSLIP_COLUMNS.map((column) => {
          const lines = statement.lines.filter((line) => line.column === column);
          if (lines.length === 0) return null;
          // Bases e informativos não se somam; nos outros vale o total impresso e, sem ele, a soma.
          const total = column === "INFORMATIVE" ? null : ((column === "EARNING" ? statement.earningsCents : statement.deductionsCents) ?? columnSum(statement, column));

          return (
            <div key={column}>
              <p className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-1 font-medium text-foreground">
                <span>{PAYSLIP_COLUMN_LABELS[column]}</span>
                {total !== null ? <span className="font-mono tabular-nums">{formatCents(total)}</span> : null}
              </p>
              <ul className="mt-1">
                {lines.map((line, index) => (
                  <li key={index} className="flex items-baseline gap-3 py-0.5">
                    <span className="min-w-0 flex-1 break-words text-muted-foreground">
                      {line.description}
                      {line.quantity ? <span className="ml-1.5 text-[length:var(--fs-10)] opacity-70">{line.quantity}</span> : null}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">{formatCents(line.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </li>
  );
}
