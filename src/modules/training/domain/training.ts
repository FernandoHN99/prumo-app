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
  /** O repouso informado é muito diferente do normal da pessoa (`markImplausible`); fica fora das médias de gasto. */
  implausible: boolean;
};

/** Quantas vezes o repouso pode passar do normal, ou ficar abaixo dele, antes de o dia sair das médias. */
const RESTING_TOLERANCE = 2;

/**
 * Marca os dias em que o repouso é mais que o dobro, ou menos que a metade, da mediana dos dias completos. O gasto de
 * repouso quase não muda de um dia para o outro: uma diferença assim é erro do relógio, não do dia. O registro continua
 * como a fonte mandou; só as médias o ignoram.
 */
export function markImplausible(days: readonly Omit<TrainingDayRecord, "implausible">[]): TrainingDayRecord[] {
  const resting = days.filter((day) => day.complete && day.restingKcal > 0).map((day) => day.restingKcal).sort((a, b) => a - b);
  const normal = resting.length ? (resting[Math.floor((resting.length - 1) / 2)] + resting[Math.ceil((resting.length - 1) / 2)]) / 2 : null;

  return days.map((day) => ({
    ...day,
    implausible: normal !== null && day.complete && (day.restingKcal > normal * RESTING_TOLERANCE || day.restingKcal < normal / RESTING_TOLERANCE),
  }));
}

/** O dia que vale para médias de gasto: completo e com repouso plausível. */
const countsForAverage = (day: TrainingDayRecord) => day.complete && !day.implausible;

/** Um valor por zona cardíaca, da 1 à 5. */
export type PerZone = [number, number, number, number, number];

export const ZONE_NAMES: readonly string[] = ["Aquecimento", "Leve", "Aeróbico", "Limiar", "Máximo"];

/** "97 a 115 bpm"; a última zona não tem fim. */
export const zoneLimits = (floors: PerZone, index: number) => (index === 4 ? `${floors[4]} bpm ou mais` : `${floors[index]} a ${floors[index + 1] - 1} bpm`);

/** O tempo somado em cada zona, só dos treinos em que a fonte o informou; nulo sem nenhum segundo em zona. */
export function zoneTotals(activities: readonly { zoneSeconds: PerZone | null }[]): PerZone | null {
  const totals: PerZone = [0, 0, 0, 0, 0];
  for (const { zoneSeconds } of activities) zoneSeconds?.forEach((seconds, index) => (totals[index] += seconds));
  return totals.some((seconds) => seconds > 0) ? totals : null;
}

/** A parte de cada zona no tempo em zonas, de 0 a 1. */
export function zoneShares(zones: PerZone): PerZone {
  const total = sum(zones);
  return zones.map((seconds) => (total ? seconds / total : 0)) as PerZone;
}

/** O índice da zona com mais tempo; nulo sem tempo em nenhuma. */
export const mainZone = (zones: PerZone | null) => (zones && Math.max(...zones) > 0 ? zones.indexOf(Math.max(...zones)) : null);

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
  zoneSeconds: PerZone | null;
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
  /** Dias completos que ficaram fora das médias pelo repouso implausível. */
  ignoredDays: number;
  trainedDays: number;
  /** Quantas semanas o período cobre (dias ÷ 7, no mínimo uma), para as médias semanais. */
  weeks: number;
};

export function summarize(days: readonly TrainingDayRecord[], activities: readonly TrainingActivityRecord[], range: DateRange): TrainingSummary {
  const complete = days.filter((day) => countsForAverage(day) && inRange(day.date, range));
  const chosen = activities.filter((activity) => inRange(activity.date, range));
  const steps = complete.flatMap((day) => (day.steps === null ? [] : [day.steps]));

  return {
    ...activityTotals(chosen),
    totalKcalPerDay: mean(complete.map((day) => day.totalKcal)),
    activeKcalPerDay: mean(complete.map((day) => day.activeKcal)),
    stepsPerDay: mean(steps),
    completeDays: complete.length,
    ignoredDays: days.filter((day) => day.implausible && inRange(day.date, range)).length,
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
    const complete = days.filter((day) => countsForAverage(day) && inRange(day.date, window));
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
