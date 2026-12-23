import { addDays, daysBetween, inRange, weekStart, type DateOnly, type DateRange } from "@/modules/training/domain/training";

// Regras puras de Recuperação (spec 147): os valores de cada dia, as médias e as semanas. Os números vêm da Garmin; aqui
// não há diagnóstico nem meta.

export type RecoveryDayRecord = {
  date: DateOnly;
  sleepSeconds: number | null;
  sleepScore: number | null;
  hrvMs: number | null;
  /** A faixa normal da pessoa naquela data; nula nas primeiras semanas de uso do relógio. */
  hrvLowMs: number | null;
  hrvHighMs: number | null;
  restingHeartRate: number | null;
  minHeartRate: number | null;
  maxHeartRate: number | null;
  stress: number | null;
  wakeBattery: number | null;
};

/** O que só se sabe com o dia acabado: num dia lido pela metade, fica vazio em vez de enganar. */
export function settleDay(day: RecoveryDayRecord, complete: boolean): RecoveryDayRecord {
  return complete ? day : { ...day, stress: null, minHeartRate: null, maxHeartRate: null };
}

export type RecoveryMetric = "sleepSeconds" | "hrvMs" | "restingHeartRate" | "wakeBattery" | "stress";

export const RECOVERY_METRICS: readonly RecoveryMetric[] = ["sleepSeconds", "hrvMs", "restingHeartRate", "wakeBattery", "stress"];

/** Quantos dias entram na média que acompanha cada valor. */
export const AVERAGE_DAYS = 7;

export type NumericField = Exclude<keyof RecoveryDayRecord, "date">;

/** O resumo de um campo num período: a média, os extremos e quantos dias têm valor. */
export type Spread = { average: number; min: number; max: number; days: number };

export function spreadOf(days: readonly RecoveryDayRecord[], field: NumericField, range?: DateRange): Spread | null {
  const values = days.flatMap((day) => ((!range || inRange(day.date, range)) && day[field] !== null ? [day[field]] : []));
  if (values.length === 0) return null;
  return { average: values.reduce((total, value) => total + value, 0) / values.length, min: Math.min(...values), max: Math.max(...values), days: values.length };
}

export const averageOf = (days: readonly RecoveryDayRecord[], field: NumericField, range: DateRange): number | null => spreadOf(days, field, range)?.average ?? null;

/** O período de mesmo tamanho logo antes; nulo quando os dados não o cobrem inteiro, para não comparar com um pedaço. */
export function previousRange(range: DateRange, covered: DateRange): DateRange | null {
  const from = addDays(range.from, -daysBetween(range.from, range.to) - 1);
  return from < covered.from ? null : { from, to: addDays(range.from, -1) };
}

export type PeriodSummary = Spread & { previous: number | null };

/** A métrica no período escolhido, com a média do período anterior de mesmo tamanho. */
export function periodSummary(days: readonly RecoveryDayRecord[], metric: RecoveryMetric, range: DateRange, covered: DateRange): PeriodSummary | null {
  const spread = spreadOf(days, metric, range);
  const before = previousRange(range, covered);
  return spread && { ...spread, previous: before && averageOf(days, metric, before) };
}

/** A média dos sete dias que terminam na data, só com os que têm valor. */
export const trailingAverage = (days: readonly RecoveryDayRecord[], field: NumericField, date: DateOnly) =>
  averageOf(days, field, { from: addDays(date, 1 - AVERAGE_DAYS), to: date });

export type LatestValue = { day: RecoveryDayRecord; value: number; average: number };

/** O último valor da métrica no período, com a média dos sete dias que terminam nele. */
export function latestValue(days: readonly RecoveryDayRecord[], metric: RecoveryMetric, range: DateRange): LatestValue | null {
  const day = days.filter((candidate) => inRange(candidate.date, range) && candidate[metric] !== null).sort((a, b) => b.date.localeCompare(a.date))[0];
  return day ? { day, value: day[metric]!, average: trailingAverage(days, metric, day.date)! } : null;
}

export type HrvPosition = "below" | "within" | "above";

/** Onde a média de sete dias está na faixa normal. Uma noite sozinha oscila demais para dizer alguma coisa. */
export function hrvPosition(average: number, day: Pick<RecoveryDayRecord, "hrvLowMs" | "hrvHighMs">): HrvPosition | null {
  if (day.hrvLowMs === null || day.hrvHighMs === null) return null;
  const shown = Math.round(average);
  return shown < day.hrvLowMs ? "below" : shown > day.hrvHighMs ? "above" : "within";
}

export type TrendPoint = { date: DateOnly; value: number | null; average: number | null; band: [number, number] | null };

/** Um ponto por dia do período, inclusive os sem dado, para a linha mostrar a falha em vez de atravessá-la. */
export function trendSeries(days: readonly RecoveryDayRecord[], metric: RecoveryMetric, range: DateRange): TrendPoint[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const points: TrendPoint[] = [];

  for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
    const day = byDate.get(date);
    const value = day?.[metric] ?? null;
    const banded = metric === "hrvMs" && day && day.hrvLowMs !== null && day.hrvHighMs !== null;

    points.push({
      date,
      value,
      average: value === null ? null : trailingAverage(days, metric, date),
      band: banded ? [day.hrvLowMs!, day.hrvHighMs!] : null,
    });
  }

  return points;
}

export type RecoveryWeek = { start: DateOnly; averages: Record<RecoveryMetric, number | null> };

/** As médias de cada semana (segunda a domingo) do período. */
export function recoveryWeeks(days: readonly RecoveryDayRecord[], range: DateRange): RecoveryWeek[] {
  const weeks: RecoveryWeek[] = [];

  for (let start = weekStart(range.from); start <= range.to; start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const window = { from: start < range.from ? range.from : start, to: end > range.to ? range.to : end };
    weeks.push({ start, averages: Object.fromEntries(RECOVERY_METRICS.map((metric) => [metric, averageOf(days, metric, window)])) as RecoveryWeek["averages"] });
  }

  return weeks;
}
