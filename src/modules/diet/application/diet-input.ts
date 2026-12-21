import { z } from "zod";

import { isDateOnly } from "@/modules/diet/domain/dates";
import { cleanLine, cleanText, LIMITS } from "@/modules/diet/domain/text";

// Esquemas de entrada da Dieta (spec 137). Ficam fora do arquivo `"use server"` para a tela (Server Actions), o
// MCP e a importação validarem exatamente o mesmo formato. Os ids são UUIDs de quem grava: gravar de novo com o
// mesmo id altera o registro em vez de duplicar (idempotência, como em Remédios).

export const dietId = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());

export const dateOnly = z.string().refine(isDateOnly, { message: "data" });

/** Texto de uma linha: vazio vira nulo. */
const line = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(cleanLine)
    .refine((text) => text.length <= max, { message: "texto longo" })
    .transform((text) => (text === "" ? null : text))
    .nullish()
    .transform((value) => value ?? null);

/** Texto livre de várias linhas: vazio vira nulo. */
const text = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform(cleanText)
    .refine((value) => value.length <= max, { message: "texto longo" })
    .transform((value) => (value === "" ? null : value))
    .nullish()
    .transform((value) => value ?? null);

const requiredLine = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(cleanLine)
    .refine((value) => value.length >= 1 && value.length <= max, { message: "obrigatório" });

/** Número com vírgula ou ponto ("72,4"), ou número; vazio vira nulo. */
const decimal = (min: number, max: number, places = 2) =>
  z
    .union([z.number(), z.string().max(20)])
    .nullish()
    .transform((value, context) => {
      if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
        return null;
      }

      const number = typeof value === "number" ? value : Number(value.trim().replace(",", "."));

      if (!Number.isFinite(number) || number < min || number > max) {
        context.addIssue({ code: "custom", message: "número" });
        return z.NEVER;
      }

      return Math.round(number * 10 ** places) / 10 ** places;
    });

const optionalDate = dateOnly.nullish().transform((value) => value ?? null);

// ---------------------------------------------------------------------------------------------------- dietas

export const PLAN_KINDS = ["PLAN", "REFEED"] as const;
export const DIET_UNITS = ["G", "ML", "UNIT"] as const;
export const NUTRITION_SOURCES = ["TACO", "TBCA", "USDA", "OPEN_FOOD_FACTS", "LABEL", "PROFESSIONAL", "MANUAL"] as const;

export const MAX_DAY_TYPES = 8;
export const MAX_MEALS = 12;
export const MAX_ITEMS = 400;

/** Do que o item é feito, pelo cadastro de alimentos (spec 139). */
const itemFoods = z
  .array(z.object({ foodId: dietId, grams: decimal(0.01, 100000).refine((value): value is number => value !== null, { message: "gramas" }) }))
  .min(1)
  .max(10)
  .nullish()
  .transform((value) => value ?? null);

/** Macros de um item inteiro (na quantidade indicada): por `foods`, calculados no servidor, ou digitados, com a fonte. */
const itemMacros = {
  foods: itemFoods,
  /** Explicação curta do que foi estimado ("geleia sem quantidade: 20 g"). */
  foodsNote: line(LIMITS.foodsNote),
  kcal: decimal(0, 20000),
  proteinG: decimal(0, 5000),
  carbsG: decimal(0, 5000),
  fatG: decimal(0, 5000),
  referenceSource: z.enum(NUTRITION_SOURCES).nullish().transform((value) => value ?? null),
  referenceName: line(LIMITS.referenceName),
};

const planItem = z.object({
  /** O `key` de um dos tipos de dia do plano; nulo = vale para todos. */
  dayType: z.string().max(40).nullish().transform((value) => value ?? null),
  food: requiredLine(LIMITS.food),
  quantity: decimal(0.01, 100000),
  unit: z.enum(DIET_UNITS).nullish().transform((value) => value ?? null),
  alternatives: line(LIMITS.alternatives),
  rawText: line(LIMITS.rawText),
  ...itemMacros,
});

const planMeal = z.object({
  name: requiredLine(LIMITS.mealName),
  optional: z.boolean().default(false),
  notes: text(LIMITS.mealNotes),
  items: z.array(planItem).max(80),
});

const planDayType = z.object({
  /** Chave do tipo dentro deste envio ("alto", "medio"…), usada pelos itens. */
  key: z.string().min(1).max(40),
  label: requiredLine(LIMITS.dayTypeLabel),
  daysPerCycle: z.number().int().min(1).max(31).nullish().transform((value) => value ?? null),
});

/** O plano em refeições e itens. Gravar a estrutura troca a anterior inteira (os itens ganham ids novos). */
export const planStructureSchema = z
  .object({
    dayTypes: z.array(planDayType).max(MAX_DAY_TYPES),
    meals: z.array(planMeal).max(MAX_MEALS),
  })
  .superRefine((structure, context) => {
    const keys = structure.dayTypes.map((type) => type.key);

    if (new Set(keys).size !== keys.length) {
      context.addIssue({ code: "custom", message: "tipos de dia repetidos" });
    }

    const items = structure.meals.flatMap((meal) => meal.items);

    if (items.length > MAX_ITEMS) {
      context.addIssue({ code: "custom", message: "itens demais" });
    }

    if (items.some((item) => item.dayType !== null && !keys.includes(item.dayType))) {
      context.addIssue({ code: "custom", message: "tipo de dia desconhecido" });
    }
  });

export const planFieldsSchema = z.object({
  id: dietId,
  label: requiredLine(LIMITS.label),
  title: line(LIMITS.title),
  kind: z.enum(PLAN_KINDS).default("PLAN"),
  professional: line(LIMITS.professional),
  receivedOn: optionalDate,
  startDate: dateOnly,
  endDate: optionalDate,
  dayStructure: line(LIMITS.dayStructure),
  cycle: text(LIMITS.cycle),
  waterLiters: decimal(0, 20),
  notes: text(LIMITS.notes),
  sourceText: text(LIMITS.sourceText),
  /** Orientações do profissional que vieram com a dieta. */
  coachFeedback: text(LIMITS.checkInText),
  cardio: text(LIMITS.checkInText),
  freeMealRule: text(LIMITS.checkInText),
  nextCheckInOn: optionalDate,
});

/** Cria ou altera uma dieta; sem `structure`, a estrutura atual fica como está. */
export const savePlanSchema = planFieldsSchema
  .extend({ structure: planStructureSchema.optional() })
  .refine((plan) => plan.endDate === null || plan.endDate >= plan.startDate, { message: "fim antes do início" });

export const itemMacrosSchema = z.object({
  planId: dietId,
  items: z
    .array(z.object({ id: dietId, ...itemMacros }))
    .min(1)
    .max(MAX_ITEMS)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, { message: "ids repetidos" }),
});

// ---------------------------------------------------------------------------------------------------- alimentos

const per100 = (max: number) => decimal(0, max).refine((value): value is number => value !== null, { message: "por 100 g, obrigatório" });
const positive = (max: number) => decimal(0.001, max, 3);

/** Um alimento do cadastro, com os valores por 100 g da fonte. */
export const foodSchema = z
  .object({
    id: dietId,
    name: requiredLine(LIMITS.foodName),
    source: z.enum(NUTRITION_SOURCES),
    sourceCode: line(LIMITS.foodSourceCode),
    sourceName: requiredLine(LIMITS.foodSourceName),
    kcal: per100(900),
    proteinG: per100(100),
    carbsG: per100(100),
    fatG: per100(100),
    gramsPerUnit: positive(10_000),
    gramsPerMl: positive(20),
    notes: text(LIMITS.foodNotes),
    /** Confirma que é outro alimento, quando o cadastro tem um parecido. */
    distinct: z.boolean().default(false),
  })
  .refine((food) => food.sourceCode !== null || !["TACO", "TBCA", "USDA", "OPEN_FOOD_FACTS"].includes(food.source), { message: "informe o código do alimento na fonte (sourceCode)" })
  .refine((food) => food.proteinG + food.carbsG + food.fatG <= 102, { message: "os macros passam de 100 g: os valores são por 100 g" });

// ---------------------------------------------------------------------------------------------------- check-ins

/** Nota de 0 a 10 (dieta e treinos). */
const grade = decimal(0, 10);

/**
 * O check-in no formato do relato pedido pelo profissional: peso em jejum (e se foi aproximado), quanto seguiu a dieta
 * e os treinos (0 a 10), a explicação quando não foi 10, a refeição livre, a fome por tipo de dia, digestão, sono,
 * intestino, treino e a observação adicional. `report` guarda a mensagem original, para o assistente reler.
 */
export const checkInSchema = z.object({
  id: dietId,
  date: dateOnly,
  weightKg: decimal(20, 400),
  weightApprox: z.boolean().default(false),
  adherenceDiet: grade,
  adherenceTraining: grade,
  adherenceNote: text(LIMITS.checkInText),
  freeMeals: text(LIMITS.checkInText),
  /** Fome de 0 a 10 por tipo de dia ("geral", "treino", "baixo"…). */
  hunger: z
    .record(z.string().min(1).max(40), z.number().int().min(0).max(10))
    .refine((value) => Object.keys(value).length <= 10, { message: "fome" })
    .nullish()
    .transform((value) => (value && Object.keys(value).length > 0 ? value : null)),
  digestion: text(LIMITS.checkInText),
  sleep: text(LIMITS.checkInText),
  gut: text(LIMITS.checkInText),
  training: text(LIMITS.checkInText),
  extra: text(LIMITS.checkInText),
  report: text(LIMITS.report),
});

// ---------------------------------------------------------------------------------------------------- fases, eventos, ajustes

export const PHASE_KINDS = ["BULKING", "CUTTING", "MAINTENANCE", "RECOMPOSITION", "TRANSITION"] as const;
export const EVENT_CATEGORIES = ["HEALTH", "INJURY", "TRAVEL", "FAMILY", "SOCIAL", "OTHER"] as const;

export const phaseSchema = z
  .object({
    id: dietId,
    name: requiredLine(LIMITS.phaseName),
    kind: z.enum(PHASE_KINDS),
    startDate: dateOnly,
    endDate: optionalDate,
    notes: text(LIMITS.phaseNotes),
  })
  .refine((phase) => phase.endDate === null || phase.endDate >= phase.startDate, { message: "fim antes do início" });

export const eventSchema = z
  .object({
    id: dietId,
    date: dateOnly,
    endDate: optionalDate,
    category: z.enum(EVENT_CATEGORIES),
    description: requiredLine(LIMITS.eventDescription),
  })
  .refine((event) => event.endDate === null || event.endDate >= event.date, { message: "fim antes do início" });

export const adjustmentSchema = z.object({
  id: dietId,
  planId: dietId,
  date: dateOnly,
  kind: requiredLine(LIMITS.adjustmentKind),
  description: z
    .string()
    .max(LIMITS.adjustmentDescription * 2)
    .transform(cleanText)
    .refine((value) => value.length >= 1 && value.length <= LIMITS.adjustmentDescription, { message: "descrição" }),
});

// ---------------------------------------------------------------------------------------------------- fotos

export const POSES = ["FRONT", "LEFT", "BACK", "RIGHT", "OTHER"] as const;

export const photoFieldsSchema = z.object({
  id: dietId,
  checkInId: dietId.nullish().transform((value) => value ?? null),
  takenOn: dateOnly,
  pose: z.enum(POSES),
  fasted: z.boolean().nullish().transform((value) => value ?? null),
  notes: line(LIMITS.photoNotes),
});

export const deleteSchema = z.object({ id: dietId });

export type SavePlanInput = z.infer<typeof savePlanSchema>;
export type PlanStructureInput = z.infer<typeof planStructureSchema>;
export type ItemMacrosInput = z.infer<typeof itemMacrosSchema>;
export type ItemFoodsInput = z.infer<typeof itemFoods>;
export type FoodInput = z.infer<typeof foodSchema>;
export type CheckInInput = z.infer<typeof checkInSchema>;
export type PhaseInput = z.infer<typeof phaseSchema>;
export type EventInput = z.infer<typeof eventSchema>;
export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
export type PhotoFieldsInput = z.infer<typeof photoFieldsSchema>;
