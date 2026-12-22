// Atalhos de período das telas de análise ("3M", "YTD", "Tudo"), em datas AAAA-MM-DD.

export type PeriodRange = { from: string; to: string };
export type PeriodPreset = { key: string; label: string; months: number | "ytd" | "all" };

/** O mesmo dia, `months` meses antes (no último dia do mês quando ele não existe). */
function monthsBefore(date: string, months: number) {
  const target = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(Number(date.slice(8, 10)), lastDay));
  return target;
}

function presetStart(months: PeriodPreset["months"], min: string, max: string) {
  if (months === "all") return min;
  if (months === "ytd") return `${max.slice(0, 4)}-01-01`;
  const start = monthsBefore(max, months);
  start.setUTCDate(start.getUTCDate() + 1);
  return start.toISOString().slice(0, 10);
}

/** O período do atalho, sem passar do primeiro dia com dado. */
export function presetRange(months: PeriodPreset["months"], min: string, max: string): PeriodRange {
  const from = presetStart(months, min, max);
  return { from: from < min ? min : from, to: max };
}

/** Só os atalhos que mudam algo: um que começa antes do primeiro dado daria o mesmo que "Tudo". */
export const visiblePresets = <T extends PeriodPreset>(presets: readonly T[], min: string, max: string) =>
  presets.filter((preset) => preset.months === "all" || presetStart(preset.months, min, max) > min);
