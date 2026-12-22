"use client";

import type { ReactNode } from "react";

import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { DatePicker } from "@/components/ui/date-picker";
import { type PeriodPreset, type PeriodRange, presetRange, visiblePresets } from "@/lib/period-presets";

// O período do topo de uma tela de análise (specs 137 e 144): "de" e "até" em `DatePicker` e os atalhos no `Segmented`
// denso, numa linha sem painel. Dieta e Treinos usam a mesma peça. `children` são os demais filtros da tela, na mesma linha.

export function PeriodFilter({
  value,
  onChange,
  min,
  max,
  presets,
  testId,
  children,
}: {
  value: PeriodRange;
  onChange: (range: PeriodRange) => void;
  /** O primeiro dia com dado. */
  min: string;
  /** O último dia: hoje, ou a última leitura. */
  max: string;
  presets: readonly PeriodPreset[];
  testId?: string;
  children?: ReactNode;
}) {
  const options = visiblePresets(presets, min, max);
  const active = options.find((preset) => {
    const range = presetRange(preset.months, min, max);
    return range.from === value.from && range.to === value.to;
  })?.key;
  const setFrom = (from: string) => from && onChange({ from, to: from > value.to ? from : value.to });
  const setTo = (to: string) => to && onChange({ from: to < value.from ? to : value.from, to });

  return (
    <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Período" data-testid={testId}>
      <div className="w-[8.5rem] max-sm:w-[calc(50%-0.25rem)] max-[22rem]:w-full">
        <DatePicker value={value.from} onChange={setFrom} min={min} max={max} aria-label="Período: de" />
      </div>
      <span className="text-xs text-muted-foreground max-sm:hidden">até</span>
      <div className="w-[8.5rem] max-sm:w-[calc(50%-0.25rem)] max-[22rem]:w-full">
        <DatePicker value={value.to} onChange={setTo} min={min} max={max} aria-label="Período: até" />
      </div>
      {children}
      <div className={`${segmentedRoot({ dense: true })} sm:ml-auto`}>
        {options.map((preset) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => onChange(presetRange(preset.months, min, max))}
            aria-pressed={active === preset.key}
            className={segmentedItem({ dense: true, active: active === preset.key })}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
