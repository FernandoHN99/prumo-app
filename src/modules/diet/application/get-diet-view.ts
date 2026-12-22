import { businessToday } from "@/lib/competence";
import { getDietContext } from "@/modules/diet/application/diet-db";
import { daysBetween, dateToDateOnly, type DateOnly } from "@/modules/diet/domain/dates";
import { dailyAverage, dayTypeTotals, type DailyAverage, type DayTypeTotal, type Macros } from "@/modules/diet/domain/macros";
import { closeOpenPlans, dominantPhase, overlapDays, periodAverage, periodRange } from "@/modules/diet/domain/periods";
import { phaseAt } from "@/modules/diet/domain/phases";
import { normalizeLabel } from "@/modules/diet/domain/text";
import { periodWeight, weightSteps, type PeriodWeight, type WeighIn, type WeightStep } from "@/modules/diet/domain/weight";

// Leituras da Dieta (spec 137, revisão de 2026-12-11). O check-in é o pai: cada um abre um período que vai até o
// próximo, com as fotos do início (as dele) e do fim (as do próximo), as dietas que valeram no período, os eventos e o
// relato do check-in seguinte, que conta como o período foi. O mesmo cálculo serve às telas e ao MCP. Tudo é lido de
// uma vez (o histórico de uma pessoa cabe em poucas centenas de linhas) e resumido com as regras de `domain/`.

type Decimalish = { toNumber(): number } | number | null;
const num = (value: Decimalish) => (value === null ? null : typeof value === "number" ? value : value.toNumber());
const day = (value: Date) => dateToDateOnly(value);
const dayOrNull = (value: Date | null) => (value ? dateToDateOnly(value) : null);

export type PhaseKind = "BULKING" | "CUTTING" | "MAINTENANCE" | "RECOMPOSITION" | "TRANSITION";
export type Pose = "FRONT" | "LEFT" | "BACK" | "RIGHT" | "OTHER";

export type DietPhaseView = { id: string; name: string; kind: PhaseKind; startDate: DateOnly; endDate: DateOnly | null; notes: string | null };
export type DietEventView = { id: string; date: DateOnly; endDate: DateOnly | null; category: string; description: string };
export type DietPhotoView = { id: string; checkInId: string | null; takenOn: DateOnly; pose: Pose; fasted: boolean | null; width: number | null; height: number | null; notes: string | null; /** Muda quando o arquivo é trocado: o endereço da imagem muda junto. */ version: number };

/** O relato de um check-in, no formato pedido pelo profissional. */
export type DietCheckInView = {
  id: string;
  date: DateOnly;
  weightKg: number | null;
  weightApprox: boolean;
  adherenceDiet: number | null;
  adherenceTraining: number | null;
  adherenceNote: string | null;
  freeMeals: string | null;
  hunger: Record<string, number> | null;
  digestion: string | null;
  sleep: string | null;
  gut: string | null;
  training: string | null;
  extra: string | null;
  /** A mensagem original do relato, que a tela não mostra mas guarda ao corrigir o check-in. */
  report: string | null;
  photos: DietPhotoView[];
  /** Contra o check-in anterior com peso. */
  step: WeightStep | null;
};

export type DietGuidance = { coachFeedback: string | null; cardio: string | null; freeMealRule: string | null; nextCheckInOn: DateOnly | null };

export type DietPlanSummary = DietGuidance & {
  id: string;
  label: string;
  title: string | null;
  kind: "PLAN" | "REFEED";
  professional: string | null;
  receivedOn: DateOnly | null;
  startDate: DateOnly;
  endDate: DateOnly | null;
  current: boolean;
  dayStructure: string | null;
  cycle: string | null;
  waterLiters: number | null;
  phase: Pick<DietPhaseView, "id" | "name" | "kind"> | null;
  totals: DayTypeTotal[];
  average: DailyAverage;
  hasFile: boolean;
  items: number;
  itemsWithMacros: number;
};

export type DietItemView = {
  id: string;
  dayTypeId: string | null;
  position: number;
  food: string;
  quantity: number | null;
  unit: "G" | "ML" | "UNIT" | null;
  alternatives: string | null;
  rawText: string | null;
  macros: Macros | null;
  referenceSource: string | null;
  referenceName: string | null;
};

export type DietMealView = { id: string; position: number; name: string; optional: boolean; notes: string | null; items: DietItemView[] };
export type DietAdjustmentView = { id: string; date: DateOnly; kind: string; description: string };

/** A dieta inteira: o resumo, os tipos de dia, as refeições, os ajustes e o texto do PDF. */
export type DietPlanDetail = {
  summary: DietPlanSummary;
  dayTypes: { id: string; label: string; daysPerCycle: number | null }[];
  meals: DietMealView[];
  adjustments: DietAdjustmentView[];
  notes: string | null;
  sourceText: string | null;
  fileName: string | null;
};

/** Um período de check-in: do check-in até o dia anterior ao próximo (o último segue até hoje). */
export type DietPeriod = {
  id: string;
  /** 1 para o primeiro check-in. */
  number: number;
  checkIn: DietCheckInView;
  /** O check-in seguinte, que fecha o período: as fotos do fim e o relato de como foi. */
  next: DietCheckInView | null;
  startDate: DateOnly;
  /** Último dia do período (inclusive). */
  lastDate: DateOnly;
  days: number;
  current: boolean;
  phase: Pick<DietPhaseView, "id" | "name" | "kind"> | null;
  /** As dietas que valeram no período, com os dias de cada uma nele; `carried` quando começou antes. */
  plans: { summary: DietPlanSummary; days: number; carried: boolean }[];
  /** Média diária de calorias e macros do período, pesada pelos dias de cada dieta (sem os high carbs). */
  average: DailyAverage;
  weight: PeriodWeight | null;
  events: DietEventView[];
  photosStart: DietPhotoView[];
  photosEnd: DietPhotoView[];
};

type Loaded = Awaited<ReturnType<typeof load>>;

async function load() {
  const { prisma } = await getDietContext();
  const [plans, checkIns, phases, events, photos] = await Promise.all([
    prisma.dietPlan.findMany({
      orderBy: [{ startDate: "asc" }, { label: "asc" }],
      include: {
        dayTypes: { orderBy: { position: "asc" } },
        meals: { orderBy: { position: "asc" } },
        items: { orderBy: [{ position: "asc" }] },
        adjustments: { orderBy: { date: "asc" } },
      },
    }),
    prisma.dietCheckIn.findMany({ orderBy: { date: "asc" } }),
    prisma.dietPhase.findMany({ orderBy: { startDate: "asc" } }),
    prisma.dietEvent.findMany({ orderBy: { date: "asc" } }),
    prisma.dietPhoto.findMany({ orderBy: [{ takenOn: "asc" }, { pose: "asc" }] }),
  ]);

  return { plans, checkIns, phases, events, photos };
}

function phaseViews(data: Loaded): DietPhaseView[] {
  return data.phases.map((phase) => ({ id: phase.id, name: phase.name, kind: phase.kind, startDate: day(phase.startDate), endDate: dayOrNull(phase.endDate), notes: phase.notes }));
}

function eventViews(data: Loaded): DietEventView[] {
  return data.events.map((event) => ({ id: event.id, date: day(event.date), endDate: dayOrNull(event.endDate), category: event.category, description: event.description }));
}

function weighIns(data: Loaded): WeighIn[] {
  return data.checkIns.filter((checkIn) => checkIn.weightKg !== null).map((checkIn) => ({ date: day(checkIn.date), weightKg: num(checkIn.weightKg)!, approx: checkIn.weightApprox }));
}

function checkInViews(data: Loaded): DietCheckInView[] {
  const steps = new Map(weightSteps(weighIns(data)).map((step) => [step.date, step]));

  return data.checkIns.map((checkIn) => ({
    id: checkIn.id,
    date: day(checkIn.date),
    weightKg: num(checkIn.weightKg),
    weightApprox: checkIn.weightApprox,
    adherenceDiet: num(checkIn.adherenceDiet),
    adherenceTraining: num(checkIn.adherenceTraining),
    adherenceNote: checkIn.adherenceNote,
    freeMeals: checkIn.freeMeals,
    hunger: (checkIn.hunger as Record<string, number> | null) ?? null,
    digestion: checkIn.digestion,
    sleep: checkIn.sleep,
    gut: checkIn.gut,
    training: checkIn.training,
    extra: checkIn.extra,
    report: checkIn.report,
    photos: data.photos
      .filter((photo) => photo.checkInId === checkIn.id)
      .map((photo) => ({ id: photo.id, checkInId: photo.checkInId, takenOn: day(photo.takenOn), pose: photo.pose, fasted: photo.fasted, width: photo.width, height: photo.height, notes: photo.notes, version: photo.updatedAt.getTime() })),
    step: checkIn.weightKg === null ? null : (steps.get(day(checkIn.date)) ?? null),
  }));
}

type LoadedPlan = Loaded["plans"][number];

function summarizePlan(plan: LoadedPlan, phases: DietPhaseView[], today: DateOnly): DietPlanSummary {
  const optionalMeals = new Set(plan.meals.filter((meal) => meal.optional).map((meal) => meal.id));
  const totals = dayTypeTotals(
    plan.dayTypes.map((type) => ({ id: type.id, label: type.label, daysPerCycle: type.daysPerCycle, position: type.position })),
    plan.items.map((item) => ({
      dayTypeId: item.dayTypeId,
      optional: optionalMeals.has(item.mealId),
      kcal: num(item.kcal),
      proteinG: num(item.proteinG),
      carbsG: num(item.carbsG),
      fatG: num(item.fatG),
    })),
  );
  const startDate = day(plan.startDate);
  const endDate = dayOrNull(plan.endDate);
  const phase = phaseAt(phases, startDate);

  return {
    id: plan.id,
    label: plan.label,
    title: plan.title,
    kind: plan.kind,
    professional: plan.professional,
    receivedOn: dayOrNull(plan.receivedOn),
    startDate,
    endDate,
    current: plan.kind === "PLAN" && startDate <= today && (endDate === null || endDate >= today),
    dayStructure: plan.dayStructure,
    cycle: plan.cycle,
    waterLiters: num(plan.waterLiters),
    phase: phase ? { id: phase.id, name: phase.name, kind: phase.kind } : null,
    totals,
    average: dailyAverage(totals),
    hasFile: plan.fileKey !== null,
    items: plan.items.length,
    itemsWithMacros: plan.items.filter((item) => item.kcal !== null && item.proteinG !== null && item.carbsG !== null && item.fatG !== null).length,
    coachFeedback: plan.coachFeedback,
    cardio: plan.cardio,
    freeMealRule: plan.freeMealRule,
    nextCheckInOn: dayOrNull(plan.nextCheckInOn),
  };
}

function detailOf(plan: LoadedPlan, summary: DietPlanSummary): DietPlanDetail {
  return {
    summary,
    dayTypes: plan.dayTypes.map((type) => ({ id: type.id, label: type.label, daysPerCycle: type.daysPerCycle })),
    meals: plan.meals.map((meal) => ({
      id: meal.id,
      position: meal.position,
      name: meal.name,
      optional: meal.optional,
      notes: meal.notes,
      items: plan.items
        .filter((item) => item.mealId === meal.id)
        .map((item) => {
          const values = [num(item.kcal), num(item.proteinG), num(item.carbsG), num(item.fatG)];
          return {
            id: item.id,
            dayTypeId: item.dayTypeId,
            position: item.position,
            food: item.food,
            quantity: num(item.quantity),
            unit: item.unit,
            alternatives: item.alternatives,
            rawText: item.rawText,
            macros: values.every((value) => value !== null) ? { kcal: values[0]!, proteinG: values[1]!, carbsG: values[2]!, fatG: values[3]! } : null,
            referenceSource: item.referenceSource,
            referenceName: item.referenceName,
          };
        }),
    })),
    adjustments: plan.adjustments.map((adjustment) => ({ id: adjustment.id, date: day(adjustment.date), kind: adjustment.kind, description: adjustment.description })),
    notes: plan.notes,
    sourceText: plan.sourceText,
    fileName: plan.fileName,
  };
}

type Model = {
  today: DateOnly;
  phases: DietPhaseView[];
  events: DietEventView[];
  plans: DietPlanSummary[];
  checkIns: DietCheckInView[];
  periods: DietPeriod[];
  steps: WeightStep[];
};

function build(data: Loaded, today: DateOnly): Model {
  const phases = phaseViews(data);
  const events = eventViews(data);
  const plans = closeOpenPlans(data.plans.map((plan) => summarizePlan(plan, phases, today)), today);
  const checkIns = checkInViews(data);
  const points = weighIns(data);

  const periods = checkIns.map((checkIn, index): DietPeriod => {
    const next = checkIns[index + 1] ?? null;
    const range = periodRange(checkIn.date, next?.date ?? null, today);
    const inPeriod = plans
      .map((summary) => ({ summary, days: overlapDays(summary.startDate, summary.kind === "REFEED" ? summary.startDate : summary.endDate, range), carried: summary.startDate < checkIn.date }))
      .filter((entry) => entry.days > 0);
    const phase = dominantPhase(phases, range);

    return {
      id: checkIn.id,
      number: index + 1,
      checkIn,
      next,
      startDate: range.start,
      lastDate: range.last,
      days: daysBetween(range.start, range.last) + 1,
      current: next === null,
      phase: phase ? { id: phase.id, name: phase.name, kind: phase.kind } : null,
      plans: inPeriod,
      average: periodAverage(inPeriod.filter((entry) => entry.summary.kind === "PLAN").map((entry) => ({ average: entry.summary.average, days: entry.days }))),
      weight: next ? periodWeight(points, checkIn.date, range.last, today) : null,
      events: events.filter((event) => event.date >= range.start && event.date <= range.last),
      photosStart: checkIn.photos,
      photosEnd: next?.photos ?? [],
    };
  });

  return { today, phases, events, plans, checkIns, periods, steps: weightSteps(points) };
}

// ---------------------------------------------------------------------------------------------------- telas

export type DietOverview = Model;

export async function getDietOverview({ now = new Date() }: { now?: Date } = {}): Promise<DietOverview> {
  return build(await load(), businessToday(now));
}

export type DietPeriodDetail = {
  period: DietPeriod;
  plans: DietPlanDetail[];
  previousId: string | null;
  nextId: string | null;
  today: DateOnly;
};

/** Um check-in com o período dele e as dietas completas. Nulo se não existe (ou não é do usuário). */
export async function getDietPeriod(checkInId: string, { now = new Date() }: { now?: Date } = {}): Promise<DietPeriodDetail | null> {
  const data = await load();
  const model = build(data, businessToday(now));
  const index = model.periods.findIndex((period) => period.id === checkInId);

  if (index < 0) {
    return null;
  }

  const period = model.periods[index];
  return {
    period,
    plans: period.plans.map((entry) => detailOf(data.plans.find((plan) => plan.id === entry.summary.id)!, entry.summary)),
    previousId: index > 0 ? model.periods[index - 1].id : null,
    nextId: index < model.periods.length - 1 ? model.periods[index + 1].id : null,
    today: model.today,
  };
}

/** Dois check-ins lado a lado (a aba Comparação e o MCP). Nulo se algum não existe. */
export async function compareDietPeriods(firstId: string, secondId: string, { now = new Date() }: { now?: Date } = {}) {
  const data = await load();
  const model = build(data, businessToday(now));
  const detail = (id: string): DietPeriodDetail | null => {
    const index = model.periods.findIndex((period) => period.id === id);
    if (index < 0) return null;
    const period = model.periods[index];
    return {
      period,
      plans: period.plans.map((entry) => detailOf(data.plans.find((plan) => plan.id === entry.summary.id)!, entry.summary)),
      previousId: null,
      nextId: null,
      today: model.today,
    };
  };
  const first = detail(firstId);
  const second = detail(secondId);
  return first && second ? { first, second } : null;
}

/** Uma dieta completa, pelo id ou pelo rótulo (sem diferenciar caixa e acento), para o MCP. Nulo se não existe. */
export async function getDietPlanDetail(key: { id: string } | { label: string }, { now = new Date() }: { now?: Date } = {}): Promise<DietPlanDetail | null> {
  const data = await load();
  const plan = data.plans.find((candidate) => ("id" in key ? candidate.id === key.id : candidate.normalizedLabel === normalizeLabel(key.label)));
  const summary = plan ? build(data, businessToday(now)).plans.find((candidate) => candidate.id === plan.id) : undefined;
  return plan && summary ? detailOf(plan, summary) : null;
}

/** Para o MCP e a análise de longo prazo: cada check-in com o período, as dietas, o peso, o relato e os eventos. */
export async function getDietSummary({ now = new Date() }: { now?: Date } = {}) {
  const model = build(await load(), businessToday(now));
  return { today: model.today, phases: model.phases, periods: model.periods, plans: model.plans, weight: model.steps };
}
