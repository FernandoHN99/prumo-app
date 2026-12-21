// Regras puras de Treinos (spec 144): categorias, nomes dos tipos, semanas e médias. Os números vêm da Garmin; o
// gasto do dia já inclui os treinos, então os dois nunca se somam.

export type DateOnly = string;

export type TrainingCategory = "STRENGTH" | "CARDIO" | "MOBILITY" | "OTHER";

export const CATEGORIES: readonly TrainingCategory[] = ["STRENGTH", "CARDIO", "MOBILITY", "OTHER"];

export const CATEGORY_LABELS: Record<TrainingCategory, string> = {
  STRENGTH: "Academia",
  CARDIO: "Cardio",
  MOBILITY: "Mobilidade",
  OTHER: "Outros",
};

/** O único lugar que decide a categoria: tipo novo da fonte entra aqui. */
export function categoryOf(typeKey: string): TrainingCategory {
  if (/strength|bouldering|climbing/.test(typeKey) && !/stair|floor/.test(typeKey)) return "STRENGTH";
  if (/mobility|yoga|pilates|stretch|breathwork|meditation/.test(typeKey)) return "MOBILITY";
  if (/running|cycling|biking|elliptical|rope|walking|swimming|hiking|rowing|cardio|stair|floor|hiit|ski|soccer|tennis/.test(typeKey)) return "CARDIO";
  return "OTHER";
}

const TYPE_LABELS: Record<string, string> = {
  strength_training: "Musculação",
  running: "Corrida",
  treadmill_running: "Esteira",
  cycling: "Bicicleta",
  indoor_cycling: "Bicicleta indoor",
  elliptical: "Elíptico",
  jump_rope: "Pular corda",
  walking: "Caminhada",
  mobility: "Mobilidade",
};

export const typeLabel = (typeKey: string, name: string) => TYPE_LABELS[typeKey] ?? name;

export type TrainingDayRecord = {
  date: DateOnly;
  totalKcal: number;
  activeKcal: number;
  restingKcal: number;
  steps: number | null;
  /** O dia já tinha acabado quando foi lido; só os completos entram em médias. */
  complete: boolean;
};

export type TrainingActivityRecord = {
  id: string;
  typeKey: string;
  name: string;
  date: DateOnly;
  /** Hora local do início, "HH:MM". */
  time: string;
  category: TrainingCategory;
  durationSeconds: number;
  distanceMeters: number | null;
  kcal: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
};

export type DateRange = { from: DateOnly; to: DateOnly };

/** A caloria do plano de dieta vigente na data; com mais de um, o que começou por último. */
export const plannedKcalOn = (diets: readonly { startDate: DateOnly; endDate: DateOnly | null; kcal: number }[]) => (date: DateOnly) =>
  diets.filter((diet) => diet.startDate <= date && (diet.endDate === null || diet.endDate >= date)).sort((a, b) => b.startDate.localeCompare(a.startDate))[0]?.kcal ?? null;

const DAY_MS = 86_400_000;
const time = (date: DateOnly) => Date.parse(`${date}T00:00:00Z`);

export const addDays = (date: DateOnly, amount: number): DateOnly => new Date(time(date) + amount * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: DateOnly, to: DateOnly) => Math.round((time(to) - time(from)) / DAY_MS);

/** A segunda-feira da semana. */
export const weekStart = (date: DateOnly): DateOnly => addDays(date, -((new Date(time(date)).getUTCDay() + 6) % 7));

export const inRange = (date: DateOnly, range: DateRange) => date >= range.from && date <= range.to;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => (values.length ? sum(values) / values.length : null);

export type ActivityTotals = { sessions: number; seconds: number; kcal: number; distanceMeters: number };

export function activityTotals(activities: readonly TrainingActivityRecord[]): ActivityTotals {
  return {
    sessions: activities.length,
    seconds: sum(activities.map((activity) => activity.durationSeconds)),
    kcal: sum(activities.map((activity) => activity.kcal ?? 0)),
    distanceMeters: sum(activities.map((activity) => activity.distanceMeters ?? 0)),
  };
}

export type TrainingSummary = ActivityTotals & {
  /** Médias por dia completo; nulas sem nenhum. */
  totalKcalPerDay: number | null;
  activeKcalPerDay: number | null;
  stepsPerDay: number | null;
  completeDays: number;
  trainedDays: number;
  /** Quantas semanas o período cobre (dias ÷ 7, no mínimo uma), para as médias semanais. */
  weeks: number;
};

export function summarize(days: readonly TrainingDayRecord[], activities: readonly TrainingActivityRecord[], range: DateRange): TrainingSummary {
  const complete = days.filter((day) => day.complete && inRange(day.date, range));
  const chosen = activities.filter((activity) => inRange(activity.date, range));
  const steps = complete.flatMap((day) => (day.steps === null ? [] : [day.steps]));

  return {
    ...activityTotals(chosen),
    totalKcalPerDay: mean(complete.map((day) => day.totalKcal)),
    activeKcalPerDay: mean(complete.map((day) => day.activeKcal)),
    stepsPerDay: mean(steps),
    completeDays: complete.length,
    trainedDays: new Set(chosen.map((activity) => activity.date)).size,
    weeks: Math.max(1, (daysBetween(range.from, range.to) + 1) / 7),
  };
}

/**
 * O trecho que os dados cobrem: do primeiro registro ao dia da última sincronização. As médias semanais não podem
 * dividir por dias que nunca foram lidos.
 */
export function coveredRange(days: readonly { date: DateOnly }[], activities: readonly { date: DateOnly }[], syncedOn: DateOnly | null, today: DateOnly): DateRange {
  const to = syncedOn && syncedOn < today ? syncedOn : today;
  const from = [...days, ...activities].reduce((first, row) => (row.date < first ? row.date : first), to);

  return { from, to };
}

export type TrainingWeek = {
  start: DateOnly;
  sessions: number;
  seconds: number;
  kcal: number;
  byCategory: Record<TrainingCategory, { sessions: number; seconds: number; kcal: number }>;
  /** Gasto médio por dia, só dos dias completos da semana. */
  totalKcalPerDay: number | null;
  completeDays: number;
  /** Caloria média do plano de dieta nos mesmos dias, quando há plano (é o planejado, não o ingerido). */
  plannedKcalPerDay: number | null;
  /** Gasto médio por dia só nos dias que têm plano, para o saldo comparar os mesmos dias. */
  spentOnPlannedDays: number | null;
  /** Quantos dias completos têm plano: o peso da semana no saldo. */
  plannedDays: number;
};

/** As semanas do período (segunda a domingo), mesmo as sem treino. `plannedKcal` dá a caloria do plano numa data. */
export function weeklySeries(
  days: readonly TrainingDayRecord[],
  activities: readonly TrainingActivityRecord[],
  range: DateRange,
  plannedKcal: (date: DateOnly) => number | null = () => null,
): TrainingWeek[] {
  const weeks: TrainingWeek[] = [];

  for (let start = weekStart(range.from); start <= range.to; start = addDays(start, 7)) {
    const window: DateRange = { from: start < range.from ? range.from : start, to: addDays(start, 6) > range.to ? range.to : addDays(start, 6) };
    const chosen = activities.filter((activity) => inRange(activity.date, window));
    const complete = days.filter((day) => day.complete && inRange(day.date, window));
    const planned = complete.flatMap((day) => {
      const kcal = plannedKcal(day.date);
      return kcal === null ? [] : [{ planned: kcal, spent: day.totalKcal }];
    });
    const totals = activityTotals(chosen);

    weeks.push({
      start,
      sessions: totals.sessions,
      seconds: totals.seconds,
      kcal: totals.kcal,
      byCategory: Object.fromEntries(
        CATEGORIES.map((category) => {
          const { sessions, seconds, kcal } = activityTotals(chosen.filter((activity) => activity.category === category));
          return [category, { sessions, seconds, kcal }];
        }),
      ) as TrainingWeek["byCategory"],
      totalKcalPerDay: mean(complete.map((day) => day.totalKcal)),
      completeDays: complete.length,
      plannedKcalPerDay: mean(planned.map((entry) => entry.planned)),
      spentOnPlannedDays: mean(planned.map((entry) => entry.spent)),
      plannedDays: planned.length,
    });
  }

  return weeks;
}
