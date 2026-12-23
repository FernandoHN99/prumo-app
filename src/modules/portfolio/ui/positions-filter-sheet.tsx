"use client";

import type { Icon } from "@phosphor-icons/react";
import { FunnelSimpleIcon } from "@phosphor-icons/react/dist/ssr";

import { BottomSheet, BottomSheetClose, BottomSheetTrigger, sheetButton } from "@/components/product/bottom-sheet";
import { cn } from "@/lib/utils";

export type FilterGroup = {
  key: string;
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** Rótulo de uma opção guardada por código, como o mês AAAA-MM. */
  formatOption?: (value: string) => string;
  /** Ausente mantém a multisseleção de Posições. */
  multiple?: boolean;
  /** A família usa o mesmo destaque discreto dos badges externos. */
  subtle?: boolean;
};

export type GroupingControl = {
  value: string | null;
  options: { value: string | null; label: string }[];
  onChange: (value: string | null) => void;
};

/**
 * Filtros de Posições no celular (spec 077): um botão ao lado da busca abre uma
 * folha de baixo para cima com cada filtro em chips de toque e o agrupamento.
 * No computador, os filtros continuam em listas na própria linha.
 */
export function PositionsFilterSheet({
  groups,
  grouping,
  resultCount,
  resultLabel = (count) => `Ver ${count} ${count === 1 ? "posição" : "posições"}`,
  onClear,
  className,
  testId = "positions-filter-sheet",
  title = "Filtros",
  icon: Icon = FunnelSimpleIcon,
  highlight,
  clearLabel = "Limpar",
}: {
  groups: FilterGroup[];
  /** Agrupamento da tabela; Gastos familiares (spec 082) não tem. */
  grouping?: GroupingControl;
  resultCount: number;
  resultLabel?: (count: number) => string;
  onClear: () => void;
  className?: string;
  testId?: string;
  /** O nome do botão e da folha, quando a escolha não é um filtro (as colunas de uma tabela). */
  title?: string;
  icon?: Icon;
  /** Destaca o botão e permite limpar. Por padrão, com algo selecionado. */
  highlight?: boolean;
  clearLabel?: string;
}) {
  const active = groups.reduce((total, group) => total + group.selected.length, 0);
  const highlighted = highlight ?? active > 0;

  return (
    <BottomSheet
      title={title}
      testId={testId}
      trigger={
        <BottomSheetTrigger
          aria-label={highlighted ? `${title}, ${active} ${active === 1 ? "ativo" : "ativos"}` : title}
          className={cn(
            "inline-flex h-10 pointer-coarse:h-11 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
            highlighted ? "border-primary/40 bg-primary/10 text-primary" : "border-border bg-card/60 text-foreground",
            className,
          )}
        >
          <Icon aria-hidden="true" size={15} weight="bold" />
          {title}
          {highlighted ? (
            <span className="rounded-full bg-primary px-1.5 font-mono text-[length:var(--fs-10)] text-primary-foreground">{active}</span>
          ) : null}
        </BottomSheetTrigger>
      }
      footer={
        <>
          <button type="button" onClick={onClear} disabled={!highlighted} className={sheetButton({ variant: "secondary" })}>
            {clearLabel}
          </button>
          <BottomSheetClose className={sheetButton({ variant: "primary" })}>{resultLabel(resultCount)}</BottomSheetClose>
        </>
      }
    >
      {grouping ? (
        <ChipGroup
          label="Agrupar"
          options={grouping.options.map((option) => ({ key: option.value ?? "", label: option.label }))}
          isOn={(key) => (grouping.value ?? "") === key}
          onToggle={(key) => grouping.onChange(key === "" ? null : key)}
        />
      ) : null}
      {groups
        .filter((group) => group.options.length > 0)
        .map((group) => (
          <ChipGroup
            key={group.key}
            label={group.label}
            count={group.selected.length}
            subtle={group.subtle}
            options={group.options.map((option) => ({ key: option, label: group.formatOption?.(option) ?? option }))}
            isOn={(key) => group.selected.includes(key)}
            onToggle={(key) =>
              group.onChange(
                group.multiple === false
                  ? [key]
                  : group.selected.includes(key)
                    ? group.selected.filter((value) => value !== key)
                    : [...group.selected, key],
              )
            }
          />
        ))}
    </BottomSheet>
  );
}

function ChipGroup({
  label,
  count = 0,
  options,
  isOn,
  onToggle,
  subtle = false,
}: {
  label: string;
  count?: number;
  options: { key: string; label: string }[];
  isOn: (key: string) => boolean;
  onToggle: (key: string) => void;
  subtle?: boolean;
}) {
  return (
    <fieldset>
      <legend className="mb-2 flex items-center gap-2 text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
        {label}
        {count > 0 ? <span className="rounded-full bg-primary/15 px-1.5 font-mono text-[length:var(--fs-10)] text-primary">{count}</span> : null}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const on = isOn(option.key);

          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(option.key)}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                on
                  ? subtle
                    ? "border-primary/30 bg-primary/[0.08] text-primary"
                    : "border-transparent bg-primary text-primary-foreground"
                  : "border-border bg-background/40 text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
