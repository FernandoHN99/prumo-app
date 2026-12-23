"use client";

import { parseAsString, useQueryStates } from "nuqs";

import { presetRange, type PeriodRange } from "@/lib/period-presets";
import { isDateOnly } from "@/modules/diet/domain/dates";

const DEFAULT_MONTHS = 3;

/** O período de uma tela no endereço (`de` e `ate`), sempre dentro do trecho que os dados cobrem; sem nada, 3 meses. */
export function usePeriodQuery(covered: PeriodRange) {
  const [query, setQuery] = useQueryStates({ de: parseAsString, ate: parseAsString }, { clearOnDefault: true });
  const initial = presetRange(DEFAULT_MONTHS, covered.from, covered.to);
  // O endereço pode trazer qualquer texto: só vale uma data do trecho coberto.
  const dateOf = (value: string | null, fallback: string) => (value && isDateOnly(value) && value >= covered.from && value <= covered.to ? value : fallback);
  const to = dateOf(query.ate, initial.to);
  const from = dateOf(query.de, initial.from);
  const range: PeriodRange = { from: from > to ? to : from, to };

  return {
    range,
    setRange: (next: PeriodRange) => void setQuery(next.from === initial.from && next.to === initial.to ? { de: null, ate: null } : { de: next.from, ate: next.to }),
  };
}
