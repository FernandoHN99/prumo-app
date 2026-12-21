import { addDays, daysBetween, type DateOnly } from "@/modules/diet/domain/dates";
import { ZERO_MACROS, type DailyAverage, type Macros } from "@/modules/diet/domain/macros";

// Períodos de check-in (spec 137, revisão de 2026-12-11): um check-in abre um período que vai até o dia anterior ao
// próximo check-in (o último segue até hoje). As dietas do período são as que valeram em algum dia dele, e a média de
// calorias e macros do período pesa cada dieta pelos dias em que ela valeu ali.

export type PeriodRange = { start: DateOnly; /** Último dia do período (inclusive). */ last: DateOnly };

export function periodRange(start: DateOnly, nextCheckIn: DateOnly | null, today: DateOnly): PeriodRange {
  return { start, last: nextCheckIn ? addDays(nextCheckIn, -1) : today < start ? start : today };
}

/** Dias em comum entre a vigência de uma dieta e o período (0 se não se cruzam). */
export function overlapDays(planStart: DateOnly, planEnd: DateOnly | null, range: PeriodRange): number {
  const from = planStart > range.start ? planStart : range.start;
  const to = planEnd === null || planEnd > range.last ? range.last : planEnd;
  return to < from ? 0 : daysBetween(from, to) + 1;
}

/** A média do período: as médias diárias das dietas, pesadas pelos dias de cada uma no período. */
export function periodAverage(plans: readonly { average: DailyAverage; days: number }[]): DailyAverage {
  const counted = plans.filter((plan) => plan.days > 0 && !plan.average.empty);

  if (counted.length === 0) {
    return { macros: ZERO_MACROS, weighted: false, complete: false, empty: true };
  }

  const total = counted.reduce((sum, plan) => sum + plan.days, 0);
  const macros = counted.reduce<Macros>(
    (sum, plan) => ({
      kcal: sum.kcal + (plan.average.macros.kcal * plan.days) / total,
      proteinG: sum.proteinG + (plan.average.macros.proteinG * plan.days) / total,
      carbsG: sum.carbsG + (plan.average.macros.carbsG * plan.days) / total,
      fatG: sum.fatG + (plan.average.macros.fatG * plan.days) / total,
    }),
    ZERO_MACROS,
  );

  return {
    macros,
    weighted: counted.length > 1,
    complete: counted.every((plan) => plan.average.complete) && counted.length === plans.filter((plan) => plan.days > 0).length,
    empty: false,
  };
}

/** A fase que cobre mais dias do período (nas fases, fim nulo = em andamento). */
export function dominantPhase<T extends { startDate: DateOnly; endDate: DateOnly | null }>(phases: readonly T[], range: PeriodRange): T | null {
  let best: T | null = null;
  let bestDays = 0;

  for (const phase of phases) {
    const days = overlapDays(phase.startDate, phase.endDate, range);
    if (days > bestDays) {
      best = phase;
      bestDays = days;
    }
  }

  return best;
}

export type PeriodDiets<T> = {
  /** A dieta do check-in: as que começaram nele, ou a que já valia, quando nenhuma começou. */
  current: T[];
  /** A que valia antes e foi trocada neste check-in. */
  previous: T | null;
  /** High carbs pontuais. */
  refeeds: T[];
};

/** Separa a dieta do check-in da que vinha de antes. As dietas chegam em ordem de início. */
export function dietsOfPeriod<T extends { carried: boolean; summary: { kind: "PLAN" | "REFEED" } }>(entries: readonly T[]): PeriodDiets<T> {
  const plans = entries.filter((entry) => entry.summary.kind === "PLAN");
  const started = plans.filter((entry) => !entry.carried);
  const before = plans.filter((entry) => entry.carried).at(-1) ?? null;

  return {
    current: started.length > 0 ? started : before ? [before] : [],
    previous: started.length > 0 ? before : null,
    refeeds: entries.filter((entry) => entry.summary.kind === "REFEED"),
  };
}

/**
 * A dieta sem data de fim vale até a véspera da próxima: cadastrar a nova já encerra a anterior, sem as duas contarem
 * juntas. High carbs não encerram nada. As dietas chegam em ordem de início.
 */
export function closeOpenPlans<T extends { kind: "PLAN" | "REFEED"; startDate: DateOnly; endDate: DateOnly | null; current: boolean }>(plans: readonly T[], today: DateOnly): T[] {
  return plans.map((plan) => {
    if (plan.kind !== "PLAN" || plan.endDate !== null) return plan;
    const next = plans.find((other) => other.kind === "PLAN" && other.startDate > plan.startDate);
    if (!next) return plan;
    const endDate = addDays(next.startDate, -1);
    return { ...plan, endDate, current: plan.startDate <= today && endDate >= today };
  });
}
