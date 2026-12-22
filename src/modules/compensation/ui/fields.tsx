"use client";

import type { ReactNode } from "react";

import { Segmented } from "@/components/product/segmented";
import { adornmentClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { formatAmountInput, MAX_AMOUNT_CENTS, parseAmountInput } from "@/lib/money";
import { MoneyInput } from "@/modules/income/ui/month-fields";
import type { FieldName, FormState } from "@/modules/compensation/application/form-model";
import { inputClass } from "@/modules/portfolio/ui/edit-dialogs";

// Campos da calculadora CLT × PJ (spec 114): rótulo pequeno em cima, campo de 16 px no celular
// como nos outros formulários, e o destaque de erro com `aria-invalid`.

export type FormApi = {
  form: FormState;
  invalid: ReadonlySet<FieldName>;
  set: <K extends FieldName>(field: K, value: FormState[K]) => void;
};

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="mb-1.5 block text-[length:var(--fs-11)] font-medium text-muted-foreground">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[length:var(--fs-11)] text-muted-foreground/80">{hint}</span> : null}
    </div>
  );
}

/** Dinheiro em reais por mês ou por ano, com o `R$` dentro do campo. */
export function AmountField({
  api,
  field,
  label,
  hint,
  ariaLabel,
}: {
  api: FormApi;
  field: FieldName;
  label: string;
  hint?: string;
  /** Quando o mesmo rótulo aparece nos dois lados, o nome acessível diz de qual lado é. */
  ariaLabel?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <MoneyInput
        label={ariaLabel ?? label}
        value={String(api.form[field])}
        invalid={api.invalid.has(field)}
        onChange={(value) => api.set(field, value as FormState[typeof field])}
      />
    </Field>
  );
}

/** Número inteiro ou decimal com a unidade à direita ("dias", "%", "meses"). */
export function NumberField({
  api,
  field,
  label,
  unit,
  hint,
  ariaLabel,
  decimal = false,
}: {
  api: FormApi;
  field: FieldName;
  label: string;
  unit: string;
  hint?: string;
  ariaLabel?: string;
  decimal?: boolean;
}) {
  return (
    <Field label={label} hint={hint}>
      <span className="relative block">
        <input
          aria-label={ariaLabel ?? label}
          value={String(api.form[field])}
          inputMode={decimal ? "decimal" : "numeric"}
          autoComplete="off"
          onChange={(event) => api.set(field, event.target.value as FormState[typeof field])}
          aria-invalid={api.invalid.has(field) || undefined}
          className={cn(inputClass, "pr-12 font-mono tabular-nums pointer-coarse:pr-20", api.invalid.has(field) && "border-destructive")}
        />
        <span className={cn("pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center", adornmentClass)}>
          {unit}
        </span>
      </span>
    </Field>
  );
}

/**
 * O salário do lado escolhido em "Partir de" (CLT ou PJ). O "Bruto | Líquido" ao lado do rótulo escolhe o
 * que está sendo informado; o equivalente do outro lado aparece no resultado.
 */
export function SalaryField({
  label,
  ariaLabel,
  basis,
  onBasis,
  basisLabel,
  value,
  onChange,
  invalid,
  testId,
}: {
  label: string;
  ariaLabel: string;
  basis: "gross" | "net";
  onBasis: (value: "gross" | "net") => void;
  /** Nome acessível do par "Bruto | Líquido". */
  basisLabel: string;
  value: string;
  onChange: (text: string) => void;
  invalid: boolean;
  testId: string;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[length:var(--fs-11)] font-medium text-muted-foreground">{label}</span>
        <Segmented
          dense
          label={basisLabel}
          options={[
            { value: "gross", label: "Bruto" },
            { value: "net", label: "Líquido" },
          ]}
          value={basis}
          onChange={onBasis}
        />
      </div>
      <span className="relative block">
        <span
          aria-hidden="true"
          className={cn("pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center", adornmentClass)}
        >
          R$
        </span>
        <input
          aria-label={ariaLabel}
          data-testid={testId}
          value={value}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            const cents = parseAmountInput(value);
            if (cents !== null && cents <= MAX_AMOUNT_CENTS) onChange(formatAmountInput(cents));
          }}
          aria-invalid={invalid || undefined}
          className={cn(inputClass, "pl-8 font-mono tabular-nums", invalid && "border-destructive")}
        />
      </span>
    </div>
  );
}
