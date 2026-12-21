"use client";

import type { ReactNode } from "react";
import { tv } from "tailwind-variants";

import { InfoHint } from "@/components/product/info-hint";

// Escolha entre poucas opções lado a lado, uma peça só para o app (spec 114): "Partir de CLT ou PJ",
// "Só o que recebo ou com FGTS e direitos" e as abas de um formulário. O ativo usa o mesmo tom dos filtros
// (contorno e fundo `primary`, guia de estilos); as classes ficam em `tailwind-variants`.

// Exportadas para os grupos que não cabem no componente (com rótulo dentro, animação do ativo): a mesma
// aparência e o mesmo tamanho, sem refazer as classes.
export const segmentedRoot = tv({
  base: "inline-flex rounded-xl border border-border bg-card/60 p-0.5",
  variants: {
    stretch: { true: "flex w-full", false: "" },
    // Mais baixo e discreto, para uma escolha dentro de um campo ("Bruto" ou "Líquido").
    dense: { true: "rounded-lg", false: "" },
  },
  defaultVariants: { stretch: false, dense: false },
});

export const segmentedItem = tv({
  base: "seg h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 sm:h-8",
  variants: {
    dense: { true: "h-7 rounded-md px-2.5 text-[length:var(--fs-11)] sm:h-7", false: "" },
    active: {
      true: "bg-primary/10 text-primary",
      false: "text-muted-foreground hover:text-foreground",
    },
    stretch: { true: "flex-1", false: "" },
  },
  defaultVariants: { active: false, stretch: false, dense: false },
});

// Uma opção com explicação própria leva o (i) dentro do mesmo botão de seleção, ao lado do rótulo; o
// (i) abre ao passar o mouse ou ao toque, sem trocar a opção, e só existe na opção selecionada.
const segmentedInfoItem = tv({
  base: "inline-flex items-center rounded-lg transition-colors",
  variants: {
    active: {
      true: "bg-primary/10 text-primary",
      false: "text-muted-foreground hover:text-foreground",
    },
    stretch: { true: "flex-1", false: "" },
  },
  defaultVariants: { active: false, stretch: false },
});

const segmentedInfoButton = tv({
  base: "seg h-8 rounded-l-lg pr-1 pl-3 text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:h-8",
  variants: { stretch: { true: "flex-1", false: "" } },
  defaultVariants: { stretch: false },
});

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  testId?: string;
  /** A explicação da opção, que abre pelo (i) ao lado do rótulo. */
  info?: { label: string; content: ReactNode; testId?: string; contentTestId?: string };
};

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  kind = "toggle",
  stretch = false,
  dense = false,
  testId,
}: {
  /** Nome acessível do grupo. */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** `toggle`: botões com estado pressionado; `tabs`: abas de um formulário. */
  kind?: "toggle" | "tabs";
  stretch?: boolean;
  /** Baixo e discreto, para uma escolha dentro de um campo. */
  dense?: boolean;
  testId?: string;
}) {
  return (
    <div
      role={kind === "tabs" ? "tablist" : "group"}
      aria-label={label}
      data-testid={testId}
      className={segmentedRoot({ stretch, dense })}
    >
      {options.map((option) => {
        const active = option.value === value;

        // O (i) só aparece na opção selecionada, para não poluir as outras.
        if (option.info && active) {
          return (
            <div key={option.value} className={segmentedInfoItem({ active, stretch })}>
              <button
                type="button"
                role={kind === "tabs" ? "tab" : undefined}
                aria-selected={kind === "tabs" ? active : undefined}
                aria-pressed={kind === "toggle" ? active : undefined}
                data-testid={option.testId}
                onClick={() => onChange(option.value)}
                className={segmentedInfoButton({ stretch })}
              >
                {option.label}
              </button>
              <InfoHint
                label={option.info.label}
                testId={option.info.testId}
                contentTestId={option.info.contentTestId}
                hover
                inherit
              >
                {option.info.content}
              </InfoHint>
            </div>
          );
        }

        return (
          <button
            key={option.value}
            type="button"
            role={kind === "tabs" ? "tab" : undefined}
            aria-selected={kind === "tabs" ? active : undefined}
            aria-pressed={kind === "toggle" ? active : undefined}
            data-testid={option.testId}
            onClick={() => onChange(option.value)}
            className={segmentedItem({ active, stretch, dense })}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
