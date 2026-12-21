"use client";

import { PlusIcon, TrashIcon } from "@phosphor-icons/react/dist/ssr";

import { DatePicker } from "@/components/ui/date-picker";
import { Picker } from "@/components/ui/picker";
import { isCompetence } from "@/lib/competence";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { daysWorked, monthBounds, payslipIncomeCents } from "@/modules/income/domain/income";
import {
  isOtherType,
  lineTypeOptions,
  type CheckedLine,
  type LineDraft,
  type LineType,
} from "@/modules/income/ui/income-lines";
import { EmployerPicker, MoneyInput } from "@/modules/income/ui/month-fields";
import { Field, inputClass } from "@/modules/portfolio/ui/edit-dialogs";

// A lista única de entradas do formulário "Lançar mês" (spec 107): cada linha escolhe o tipo, e o tipo
// decide os campos (holerite: empresa, período, líquido e bruto; entrada simples: o valor).

const removeButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[length:var(--fs-11)] font-medium text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50";

export function IncomeLinesSection({
  lines,
  month,
  employers,
  touched,
  onChange,
  onType,
  onRemove,
  onAdd,
}: {
  lines: readonly CheckedLine[];
  month: string;
  employers: readonly string[];
  touched: boolean;
  onChange: (key: string, patch: Partial<LineDraft>) => void;
  onType: (key: string, type: LineType) => void;
  onRemove: (key: string) => void;
  onAdd: () => void;
}) {
  const bounds = isCompetence(month) ? monthBounds(month) : null;
  const employerOptions = (current: string) =>
    [...new Set([current, ...employers].filter((employer) => employer.trim() !== ""))].map((employer) => ({ value: employer, label: employer }));

  return (
    <fieldset className="min-w-0" data-testid="income-lines">
      <legend className="mb-2 flex items-center gap-2 text-[length:var(--fs-11)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-chart-saved" />
        Entradas
      </legend>
      <div className="space-y-3">
        {lines.map(({ draft, family, problem, payslip }, index) => {
          const label = `Entrada ${index + 1}`;
          const invalid = (...problems: string[]) => touched && problem !== null && problems.includes(problem);
          const days = family === "payslip" && bounds && !problem && payslip ? daysWorked(draft.startsOn, draft.endsOn) : null;
          const income = family === "payslip" && !problem && payslip ? payslipIncomeCents(payslip) : null;

          return (
            <div key={draft.key} data-testid={family === "payslip" ? "income-payslip" : "income-entry"} className="rounded-xl border border-border bg-background/30 p-3">
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <Field label="Tipo">
                  <Picker
                    aria-label={`${label}: tipo`}
                    options={lineTypeOptions(draft.type)}
                    value={draft.type}
                    onValueChange={(type) => onType(draft.key, type as LineType)}
                    searchable={false}
                  />
                </Field>

                {family === "payslip" ? (
                  <Field label="Empresa">
                    <EmployerPicker
                      label={`${label}: empresa`}
                      value={draft.employer}
                      options={employerOptions(draft.employer)}
                      invalid={invalid("employer")}
                      onChange={(employer) => onChange(draft.key, { employer })}
                    />
                  </Field>
                ) : (
                  <Field label="Valor">
                    <MoneyInput
                      label={`${label}: valor`}
                      value={draft.amount}
                      invalid={invalid("amount")}
                      onChange={(amount) => onChange(draft.key, { amount })}
                    />
                  </Field>
                )}

                {isOtherType(draft.type) ? (
                  <div className="min-[420px]:col-span-2">
                    <Field label="Nome livre">
                      <input
                        aria-label={`${label}: nome`}
                        value={draft.label}
                        maxLength={60}
                        autoComplete="off"
                        onChange={(event) => onChange(draft.key, { label: event.target.value })}
                        placeholder={family === "payslip" ? "Ex.: Bônus, Rescisão" : "Ex.: Reembolso, venda do monitor"}
                        aria-invalid={invalid("label") || undefined}
                        className={cn(inputClass, invalid("label") && "border-destructive")}
                      />
                    </Field>
                  </div>
                ) : null}

                {family === "payslip" ? (
                  <>
                    <Field label="Salário líquido">
                      <MoneyInput
                        label={`${label}: salário líquido`}
                        value={draft.net}
                        invalid={invalid("net")}
                        onChange={(net) => onChange(draft.key, { net })}
                      />
                    </Field>
                    <Field label="Salário bruto">
                      <MoneyInput
                        label={`${label}: salário bruto`}
                        value={draft.gross}
                        invalid={invalid("gross")}
                        onChange={(gross) => onChange(draft.key, { gross })}
                      />
                    </Field>
                    <Field label="Início">
                      <DatePicker
                        aria-label={`${label}: início`}
                        value={draft.startsOn}
                        min={bounds?.first}
                        max={bounds?.last}
                        invalid={invalid("dates", "order", "outside")}
                        onChange={(startsOn) => onChange(draft.key, { startsOn, ...prorationPatch(month, draft, { startsOn }) })}
                      />
                    </Field>
                    <Field label="Fim">
                      <DatePicker
                        aria-label={`${label}: fim`}
                        value={draft.endsOn}
                        min={bounds?.first}
                        max={bounds?.last}
                        invalid={invalid("dates", "order", "outside")}
                        onChange={(endsOn) => onChange(draft.key, { endsOn, ...prorationPatch(month, draft, { endsOn }) })}
                      />
                    </Field>
                    <div className="flex flex-col min-[420px]:col-span-2 min-[420px]:flex-row min-[420px]:gap-6">
                      <label className="flex min-h-8 items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.prorated}
                          aria-label={`${label}: proporcional aos dias`}
                          onChange={(event) => onChange(draft.key, { prorated: event.target.checked })}
                          className="size-4 accent-[var(--primary)]"
                        />
                        Proporcional aos dias
                      </label>
                      <label className="flex min-h-8 items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.taxable}
                          aria-label={`${label}: tributável`}
                          onChange={(event) => onChange(draft.key, { taxable: event.target.checked })}
                          className="size-4 accent-[var(--primary)]"
                        />
                        <span>
                          Tributável <span className="text-muted-foreground">(limite do PGBL)</span>
                        </span>
                      </label>
                    </div>
                  </>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-[length:var(--fs-11)]">
                <span className="text-muted-foreground">
                  {family === "payslip" ? (
                    <>
                      {days !== null ? `${days} ${days === 1 ? "dia" : "dias"}` : "—"}
                      {income !== null ? (
                        <>
                          {" · bruto "}
                          <span className={cn("font-mono", draft.taxable ? "text-foreground" : "text-muted-foreground line-through")}>{formatCents(income)}</span>
                          {draft.taxable ? null : " não tributável"}
                        </>
                      ) : null}
                    </>
                  ) : null}
                </span>
                <button type="button" onClick={() => onRemove(draft.key)} className={removeButtonClass}>
                  <TrashIcon aria-hidden="true" size={13} />
                  Remover
                </button>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onAdd}
          disabled={!isCompetence(month)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40"
        >
          <PlusIcon aria-hidden="true" size={13} weight="bold" />
          Adicionar entrada
        </button>
      </div>
    </fieldset>
  );
}

/** Período parcial pede o cálculo proporcional; o mês inteiro, não. */
function prorationPatch(month: string, draft: LineDraft, change: { startsOn?: string; endsOn?: string }): Partial<LineDraft> {
  const startsOn = change.startsOn ?? draft.startsOn;
  const endsOn = change.endsOn ?? draft.endsOn;

  if (!isCompetence(month) || !startsOn || !endsOn) return {};

  const bounds = monthBounds(month);
  return { prorated: !(startsOn === bounds.first && endsOn === bounds.last) };
}
