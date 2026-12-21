"use client";

import { PlusMinusIcon } from "@phosphor-icons/react/dist/ssr";
import { useRef, type ReactNode } from "react";

import { adornmentClass } from "@/components/ui/field";
import { Picker } from "@/components/ui/picker";
import { formatAmountInput, MAX_AMOUNT_CENTS, parseAmountInput, parseSignedAmountInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { inputClass } from "@/modules/portfolio/ui/edit-dialogs";

// Campos do formulário "Lançar mês" (specs 088 e 107): o dinheiro, a empresa do holerite e a linha da prévia.

export function MoneyInput({
  label,
  value,
  invalid,
  signed = false,
  onChange,
}: {
  label: string;
  value: string;
  invalid: boolean;
  /** Aceita valor negativo e mostra o botão do sinal (o teclado decimal do celular não tem o menos). */
  signed?: boolean;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const parse = signed ? parseSignedAmountInput : parseAmountInput;
  const negative = signed && /^[-−]/.test(value.trim());

  const toggleSign = () => {
    const text = value.trim();
    onChange(negative ? text.replace(/^[-−]\s*/, "") : `-${text}`);
    inputRef.current?.focus();
  };

  return (
    <span className="relative block">
      <span className={cn("pointer-events-none absolute inset-y-0 left-2.5 grid place-items-center", adornmentClass)}>R$</span>
      <input
        ref={inputRef}
        aria-label={label}
        value={value}
        inputMode="decimal"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          const cents = parse(value);
          if (cents !== null && Math.abs(cents) <= MAX_AMOUNT_CENTS) onChange(formatAmountInput(cents));
        }}
        placeholder="0,00"
        aria-invalid={invalid || undefined}
        className={cn(inputClass, "pl-8 font-mono tabular-nums", signed && "pr-9", invalid && "border-destructive")}
      />
      {signed ? (
        <button
          type="button"
          aria-label={`${label}: ${negative ? "tirar o sinal de menos" : "valor negativo"}`}
          aria-pressed={negative}
          title="Valor negativo (estorno ou reembolso)"
          onClick={toggleSign}
          className={cn(
            "absolute inset-y-1 right-1 grid w-7 place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
            negative && "bg-chart-spent/15 text-chart-spent hover:text-chart-spent",
          )}
        >
          <PlusMinusIcon aria-hidden="true" size={14} weight="bold" />
        </button>
      ) : null}
    </span>
  );
}

export function EmployerPicker({
  label,
  value,
  options,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  invalid: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Picker
      aria-label={label}
      options={options}
      value={value.trim() === "" ? null : value}
      placeholder="Escolha ou digite"
      invalid={invalid}
      onValueChange={onChange}
      onCreate={(text) => onChange(text.trim().replace(/\s+/g, " ").slice(0, 80))}
      createLabel={(text) => `Usar “${text}”`}
      emptyMessage="Digite o nome da empresa"
    />
  );
}

export function PreviewRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono text-foreground">{children}</dd>
    </div>
  );
}
