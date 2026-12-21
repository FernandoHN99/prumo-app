import { addDays, daysBetween, type DateOnly } from "@/modules/diet/domain/dates";

// Peso ao longo do tempo (spec 137): a variação entre check-ins e dentro do período de cada dieta, em kg e em
// gramas por dia (a métrica da planilha antiga do usuário).

export type WeighIn = { date: DateOnly; weightKg: number; approx: boolean };

export type WeightStep = WeighIn & {
  /** Contra o check-in anterior com peso; nulo no primeiro. */
  deltaKg: number | null;
  days: number | null;
  gramsPerDay: number | null;
};

export function sortWeighIns(points: readonly WeighIn[]): WeighIn[] {
  return [...points].sort((a, b) => a.date.localeCompare(b.date));
}

export function weightSteps(points: readonly WeighIn[]): WeightStep[] {
  const sorted = sortWeighIns(points);

  return sorted.map((point, index) => {
    const previous = index > 0 ? sorted[index - 1] : null;

    if (!previous) {
      return { ...point, deltaKg: null, days: null, gramsPerDay: null };
    }

    const days = daysBetween(previous.date, point.date);
    const deltaKg = point.weightKg - previous.weightKg;
    return { ...point, deltaKg, days, gramsPerDay: days > 0 ? (deltaKg * 1000) / days : null };
  });
}

export type PeriodWeight = {
  start: WeighIn;
  end: WeighIn;
  deltaKg: number;
  days: number;
  gramsPerDay: number | null;
  /** Algum dos dois pesos foi informado como aproximado. */
  approx: boolean;
};

/**
 * Peso no período de uma dieta: o último check-in até o dia de início (o que a originou) contra o último até o
 * dia seguinte ao fim (o check-in que fecha a dieta costuma ser no dia em que a próxima começa). Sem fim, até
 * `today`. Nulo se não houver dois pesos distintos no intervalo.
 */
export function periodWeight(points: readonly WeighIn[], startDate: DateOnly, endDate: DateOnly | null, today: DateOnly): PeriodWeight | null {
  const sorted = sortWeighIns(points);
  const limit = endDate ? addDays(endDate, 1) : today;
  const start = [...sorted].reverse().find((point) => point.date <= startDate) ?? sorted.find((point) => point.date >= startDate && point.date <= limit);
  const end = [...sorted].reverse().find((point) => point.date <= limit);

  if (!start || !end || end.date <= start.date) {
    return null;
  }

  const days = daysBetween(start.date, end.date);
  const deltaKg = end.weightKg - start.weightKg;
  return { start, end, deltaKg, days, gramsPerDay: days > 0 ? (deltaKg * 1000) / days : null, approx: start.approx || end.approx };
}
