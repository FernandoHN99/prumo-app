"use client";

import type { ReactNode } from "react";

import { adornmentClass, inputClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";

// Campos da calculadora de dieta (spec 135), no mesmo desenho dos da CLT × PJ: rótulo pequeno em cima,
// unidade dentro do campo à direita, uma linha de ajuda embaixo e o erro com `aria-invalid`.

export const pt = (value: number, digits = 0) =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

export function FieldLabel({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="mb-1.5 block text-[length:var(--fs-11)] font-medium text-muted-foreground">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[length:var(--fs-11)] text-muted-foreground/80">{hint}</span> : null}
    </div>
  );
}

export function UnitInput({
  label,
  value,
  onChange,
  unit,
  invalid = false,
  decimal = false,
  testId,
  className,
  describedBy,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  unit: string;
  invalid?: boolean;
  decimal?: boolean;
  testId?: string;
  className?: string;
  /** O texto que descreve o campo, como o limite "até N g". */
  describedBy?: string;
}) {
  return (
    <span className={cn("relative block", className)}>
      <input
        aria-label={label}
        aria-describedby={describedBy}
        data-testid={testId}
        value={value}
        inputMode={decimal ? "decimal" : "numeric"}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid || undefined}
        className={cn(inputClass, "pr-12 font-mono tabular-nums pointer-coarse:pr-14", invalid && "border-destructive")}
      />
      <span className={cn("pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center", adornmentClass)}>{unit}</span>
    </span>
  );
}

export function NumberField({
  label,
  hint,
  ...input
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (text: string) => void;
  unit: string;
  invalid?: boolean;
  decimal?: boolean;
  testId?: string;
}) {
  return (
    <FieldLabel label={label} hint={hint}>
      <UnitInput label={label} {...input} />
    </FieldLabel>
  );
}
