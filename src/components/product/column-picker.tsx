"use client";

import { ColumnsIcon } from "@phosphor-icons/react/dist/ssr";
import { useCallback, useMemo, useSyncExternalStore } from "react";

import { MultiSelectFilter } from "@/modules/portfolio/ui/multi-select-filter";
import { PositionsFilterSheet } from "@/modules/portfolio/ui/positions-filter-sheet";

// As colunas à mostra numa tabela (spec 147): a escolha é de quem usa e fica guardada neste navegador. As peças são as dos
// filtros: a lista de múltipla escolha no computador e a folha de baixo no celular. Sem escolha, todas aparecem.

const CHANGED = "prumo:colunas";

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** As colunas escolhidas, sempre na ordem da tabela e com ao menos uma. */
export function useVisibleColumns<Id extends string>(table: string, all: readonly Id[]) {
  const key = `prumo.colunas.${table}`;
  const stored = useSyncExternalStore(subscribe, () => read(key), () => null);
  const visible = useMemo(() => {
    const chosen = new Set(stored?.split(","));
    const known = all.filter((id) => chosen.has(id));
    return known.length ? known : all;
  }, [stored, all]);

  const setVisible = useCallback(
    (next: readonly string[]) => {
      const known = all.filter((id) => next.includes(id));
      // Desmarcar a última deixaria a tabela vazia.
      if (known.length === 0) return;
      try {
        if (known.length === all.length) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, known.join(","));
      } catch {
        // Sem armazenamento (navegação privada), a tabela segue com todas.
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [all, key],
  );

  return { visible, setVisible, reset: () => setVisible(all), changed: visible.length < all.length };
}

export function ColumnPicker<Id extends string>({
  columns,
  labelOf,
  testId,
}: {
  columns: ReturnType<typeof useVisibleColumns<Id>> & { all: readonly Id[] };
  labelOf: (id: Id) => string;
  testId: string;
}) {
  const group = {
    key: "colunas",
    label: "Colunas",
    options: [...columns.all],
    selected: [...columns.visible],
    onChange: columns.setVisible,
    formatOption: (value: string) => labelOf(value as Id),
  };

  return (
    <div data-testid={testId}>
      <PositionsFilterSheet
        className="sm:hidden"
        testId={`${testId}-sheet`}
        title="Colunas"
        icon={ColumnsIcon}
        groups={[{ ...group, label: "Mostrar" }]}
        resultCount={columns.visible.length}
        resultLabel={(count) => `Ver ${count} ${count === 1 ? "coluna" : "colunas"}`}
        highlight={columns.changed}
        clearLabel="Mostrar todas"
        onClear={columns.reset}
      />
      <div className="max-sm:hidden">
        <MultiSelectFilter
          label={group.label}
          options={group.options}
          selected={group.selected}
          onChange={group.onChange}
          formatOption={group.formatOption}
          highlight={columns.changed}
          listLabel="Colunas à mostra"
          clearLabel="Mostrar todas"
          onClear={columns.reset}
        />
      </div>
    </div>
  );
}
