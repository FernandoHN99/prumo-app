"use client";

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { useState } from "react";

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxFooter,
  ComboboxItem,
  ComboboxList,
  ComboboxSearch,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { cn } from "@/lib/utils";

export function MultiSelectFilter({
  label,
  options,
  selected,
  onChange,
  formatOption,
  multiple = true,
  highlight = selected.length > 0,
  listLabel = `Filtrar por ${label}`,
  clearLabel = "Limpar seleção",
  onClear = () => onChange([]),
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** Rótulo de uma opção guardada por código, como o mês AAAA-MM ou o id da pessoa. */
  formatOption?: (value: string) => string;
  /** Gastos familiares usa seleção única para pessoa e, por padrão, mês. */
  multiple?: boolean;
  /** Destaca o botão e oferece limpar. Por padrão, com algo selecionado; o seletor de colunas, só fora do padrão. */
  highlight?: boolean;
  listLabel?: string;
  clearLabel?: string;
  onClear?: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Combobox<string, boolean>
      multiple={multiple}
      items={options}
      itemToStringLabel={formatOption}
      value={multiple ? selected : (selected[0] ?? null)}
      open={open}
      onOpenChange={setOpen}
      onValueChange={(next) => onChange(Array.isArray(next) ? [...next] : next ? [next] : [])}
      onInputValueChange={(_, details) => {
        // Mantém o texto da busca ao marcar várias opções seguidas.
        if (multiple && details.isItemPress) {
          details.cancel();
        }
      }}
    >
      <ComboboxTrigger
        aria-label={
          selected.length > 0
            ? `${label} ${selected.length} ${selected.length === 1 ? "selecionado" : "selecionados"}`
            : label
        }
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[length:var(--fs-11)] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
          highlight
            ? "border-primary/40 bg-primary/10 text-primary"
            : "border-border bg-card/60 text-muted-foreground hover:text-foreground data-popup-open:text-foreground",
        )}
      >
        {label}
        {highlight ? (
          <span className="rounded-full bg-primary px-1.5 font-mono text-[length:var(--fs-10)] text-primary-foreground">
            {selected.length}
          </span>
        ) : null}
        <CaretDownIcon
          aria-hidden="true"
          className="transition-transform duration-150 in-data-popup-open:rotate-180"
          size={11}
          weight="bold"
        />
      </ComboboxTrigger>
      <ComboboxContent aria-label={listLabel} className="w-[max(var(--anchor-width),14rem)]">
        {/* A busca também conduz o teclado; no toque o Base UI não a foca, sem abrir o teclado virtual. */}
        <ComboboxSearch aria-label={`Buscar em ${label}`} placeholder="Buscar" />
        <ComboboxEmpty>Nenhuma opção encontrada</ComboboxEmpty>
        <ComboboxList>
          {(option: string) => (
            <ComboboxItem key={option} value={option} indicator={multiple ? "checkbox" : "check"}>
              <span className="min-w-0 flex-1 truncate">{formatOption?.(option) ?? option}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
        {highlight && multiple ? (
          <ComboboxFooter>
            <button
              type="button"
              onClick={() => {
                // Fecha a lista, como o menu anterior: o botão some ao limpar e o
                // foco volta para o filtro em vez de se perder na página.
                setOpen(false);
                onClear();
              }}
              className="flex w-full items-center rounded-lg px-2.5 py-2 text-[length:var(--fs-11)] text-muted-foreground outline-none transition-colors select-none hover:bg-white/[0.06] hover:text-foreground focus-visible:bg-white/[0.06] focus-visible:text-foreground"
            >
              {clearLabel}
            </button>
          </ComboboxFooter>
        ) : null}
      </ComboboxContent>
    </Combobox>
  );
}
