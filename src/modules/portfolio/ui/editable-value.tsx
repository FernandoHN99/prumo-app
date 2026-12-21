"use client";

import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { useRef, useState } from "react";

import { field } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { parseTypedNumber } from "@/modules/portfolio/presentation/portfolio-format";

// O valor de um deslizante, que também se digita (spec 124): parado é o número por extenso; ao clicar vira
// um campo. Enter ou sair do campo confirma, Esc desiste. A faixa aceita pode ser maior que a do
// deslizante, que então fica na ponta.

export function EditableValue({
  label,
  value,
  display,
  min,
  max,
  integer = false,
  onCommit,
}: {
  label: string;
  value: number;
  /** O valor como aparece parado ("R$ 3.256", "10 anos"). */
  display: string;
  min: number;
  max: number;
  integer?: boolean;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [rejected, setRejected] = useState(false);
  const initial = useRef("");
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = (refocus: boolean) => {
    setDraft(null);
    setRejected(false);
    // Pelo teclado, o foco volta ao valor; ao sair do campo, fica onde o usuário clicou.
    if (refocus) requestAnimationFrame(() => buttonRef.current?.focus());
  };

  const commit = (refocus: boolean) => {
    if (draft === null) return;
    // Sem mudança, nada é gravado: o valor continua acompanhando o histórico.
    if (draft === initial.current) return close(refocus);

    const parsed = parseTypedNumber(draft);
    if (parsed !== null && parsed >= min && parsed <= max && (!integer || Number.isInteger(parsed))) {
      onCommit(Number(parsed.toFixed(2)));
      return close(refocus);
    }

    // No Enter o campo fica, marcado; ao sair dele, volta o valor que estava.
    if (refocus) setRejected(true);
    else close(false);
  };

  if (draft === null) {
    return (
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Editar ${label}: ${display}`}
        onClick={() => {
          initial.current = String(Number(value.toFixed(2))).replace(".", ",");
          setDraft(initial.current);
        }}
        className="group -mr-1.5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-transparent px-1.5 font-mono text-lg font-semibold tracking-[-0.03em] tabular-nums outline-none transition-colors hover:border-border hover:bg-card/60 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <PencilSimpleIcon aria-hidden="true" size={12} className="text-muted-foreground/60 group-hover:text-primary" />
        {display}
      </button>
    );
  }

  return (
    <input
      autoFocus
      data-featured
      value={draft}
      aria-label={label}
      aria-invalid={rejected || undefined}
      autoComplete="off"
      // O teclado numérico do iPhone não tem o sinal de menos.
      inputMode={min < 0 ? "text" : "decimal"}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        setDraft(event.target.value);
        setRejected(false);
      }}
      onBlur={() => commit(false)}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit(true);
        if (event.key === "Escape") close(true);
      }}
      className={cn(
        field({ size: "featured" }), "-mr-1.5 h-8 w-32 border-primary/50 bg-card px-1.5 text-right font-mono font-semibold tracking-[-0.03em] tabular-nums pointer-coarse:h-10",
        rejected && "border-destructive",
      )}
    />
  );
}
