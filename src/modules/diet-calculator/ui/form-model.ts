import type { Macros, Profile } from "@/modules/diet-calculator/domain/macros";
import {
  ACTIVITY_LEVELS,
  DEFAULT_COEFFICIENTS,
  GOALS,
  PROFILE_LIMITS,
  type ActivityKey,
  type Coefficients,
  type Goal,
  type Sex,
} from "@/modules/diet-calculator/domain/parameters";

// O formulário da calculadora de dieta (spec 135) guarda o texto dos campos, como digitado; aqui ele vira
// números. O rascunho no navegador guarda o mesmo formato e passa por `sanitizeDraft` ao voltar.

export type ProfileForm = {
  sex: Sex;
  age: string;
  weight: string;
  height: string;
  activity: ActivityKey;
  goal: Goal;
};

export type CoefficientsForm = Record<keyof Coefficients, string>;

/** As metas na tela: TMB e gasto vêm do último "Calcular metas"; a meta e os gramas o usuário pode editar. */
export type PlanForm = {
  bmr: number | null;
  tdee: number | null;
  goalKcal: string;
  protein: string;
  fat: string;
  carbs: string;
  /** O perfil e os ajustes do último cálculo, para avisar quando mudaram. */
  basis: string | null;
};

export type Draft = { profile: ProfileForm; coefficients: CoefficientsForm; plan: PlanForm };

export type ProfileField = "age" | "weight" | "height";

export const DEFAULT_PROFILE: ProfileForm = {
  sex: "male",
  age: "",
  weight: "",
  height: "",
  activity: "sedentary",
  goal: "maintain",
};

export const EMPTY_PLAN: PlanForm = { bmr: null, tdee: null, goalKcal: "", protein: "", fat: "", carbs: "", basis: null };

export const COEFFICIENT_LIMITS: Record<keyof Coefficients, { min: number; max: number }> = {
  proteinLoss: { min: 0, max: 5 },
  proteinMaintain: { min: 0, max: 5 },
  proteinGain: { min: 0, max: 5 },
  fatMale: { min: 0, max: 5 },
  fatFemale: { min: 0, max: 5 },
  deficitPercent: { min: 0, max: 50 },
  surplusKcal: { min: 0, max: 1500 },
};

const COEFFICIENT_KEYS = Object.keys(DEFAULT_COEFFICIENTS) as (keyof Coefficients)[];

export function coefficientsToForm(coefficients: Coefficients): CoefficientsForm {
  return Object.fromEntries(
    COEFFICIENT_KEYS.map((key) => [key, String(coefficients[key]).replace(".", ",")]),
  ) as CoefficientsForm;
}

export const DEFAULT_COEFFICIENTS_FORM = coefficientsToForm(DEFAULT_COEFFICIENTS);

/** Número digitado com vírgula ou ponto; vazio ou inválido vira `null`. */
export function parseDecimal(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  return Number(normalized);
}

/** Gramas e calorias: só inteiros. */
export function parseInteger(text: string): number | null {
  const normalized = text.trim();
  return /^\d+$/.test(normalized) ? Number(normalized) : null;
}

const within = (value: number | null, { min, max }: { min: number; max: number }) =>
  value !== null && value >= min && value <= max;

export type ParsedProfile =
  | { kind: "ready"; profile: Profile }
  /** `invalid`: preenchidos fora da faixa (ficam em vermelho); `missing`: ainda vazios. */
  | { kind: "incomplete"; invalid: ProfileField[]; missing: ProfileField[] };

export function parseProfile(form: ProfileForm): ParsedProfile {
  const values = {
    age: parseInteger(form.age),
    weight: parseDecimal(form.weight),
    height: parseDecimal(form.height),
  };
  const limits = { age: PROFILE_LIMITS.age, weight: PROFILE_LIMITS.weightKg, height: PROFILE_LIMITS.heightCm };
  const fields: ProfileField[] = ["age", "weight", "height"];
  const missing = fields.filter((field) => form[field].trim() === "");
  // O peso aceita uma casa decimal (spec 135).
  const oneDecimal = /^\d+([.,]\d)?$/.test(form.weight.trim());
  const invalid = fields.filter(
    (field) =>
      form[field].trim() !== "" && (!within(values[field], limits[field]) || (field === "weight" && !oneDecimal)),
  );

  if (missing.length > 0 || invalid.length > 0) {
    return { kind: "incomplete", invalid, missing };
  }

  return {
    kind: "ready",
    profile: {
      sex: form.sex,
      age: values.age!,
      weightKg: values.weight!,
      heightCm: values.height!,
      activity: form.activity,
      goal: form.goal,
    },
  };
}

export type ParsedCoefficients = { kind: "ready"; coefficients: Coefficients } | { kind: "invalid"; fields: (keyof Coefficients)[] };

export function parseCoefficients(form: CoefficientsForm): ParsedCoefficients {
  const fields = COEFFICIENT_KEYS.filter((key) => !within(parseDecimal(form[key]), COEFFICIENT_LIMITS[key]));

  if (fields.length > 0) return { kind: "invalid", fields };

  return {
    kind: "ready",
    coefficients: Object.fromEntries(COEFFICIENT_KEYS.map((key) => [key, parseDecimal(form[key])!])) as Coefficients,
  };
}

/** Os gramas do plano como números; o campo vazio fica `null`. */
export function planMacros(plan: PlanForm): Macros {
  return { protein: parseInteger(plan.protein), fat: parseInteger(plan.fat), carbs: parseInteger(plan.carbs) };
}

/** O peso do perfil para o g/kg, mesmo com outro campo do perfil incompleto. */
export function profileWeight(form: ProfileForm): number | null {
  const weight = parseDecimal(form.weight);
  return /^\d+([.,]\d)?$/.test(form.weight.trim()) && within(weight, PROFILE_LIMITS.weightKg) ? weight : null;
}

export function basisOf(profile: Profile, coefficients: Coefficients) {
  return JSON.stringify({ profile, coefficients });
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const text = (value: unknown, max = 12) => (typeof value === "string" ? value.slice(0, max) : "");

const finiteOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** O rascunho lido do navegador: qualquer coisa estranha volta ao padrão, campo a campo. */
export function sanitizeDraft(value: unknown): Draft {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const profile = (raw.profile && typeof raw.profile === "object" ? raw.profile : {}) as Record<string, unknown>;
  const coefficients = (raw.coefficients && typeof raw.coefficients === "object" ? raw.coefficients : {}) as Record<string, unknown>;
  const plan = (raw.plan && typeof raw.plan === "object" ? raw.plan : {}) as Record<string, unknown>;

  return {
    profile: {
      sex: pick(profile.sex, ["male", "female"] as const, DEFAULT_PROFILE.sex),
      age: text(profile.age),
      weight: text(profile.weight),
      height: text(profile.height),
      activity: pick(
        profile.activity,
        ACTIVITY_LEVELS.map((level) => level.key),
        DEFAULT_PROFILE.activity,
      ),
      goal: pick(
        profile.goal,
        GOALS.map((goal) => goal.key),
        DEFAULT_PROFILE.goal,
      ),
    },
    coefficients: Object.fromEntries(
      COEFFICIENT_KEYS.map((key) => [key, typeof coefficients[key] === "string" ? text(coefficients[key]) : DEFAULT_COEFFICIENTS_FORM[key]]),
    ) as CoefficientsForm,
    plan: {
      bmr: finiteOrNull(plan.bmr),
      tdee: finiteOrNull(plan.tdee),
      goalKcal: text(plan.goalKcal),
      protein: text(plan.protein),
      fat: text(plan.fat),
      carbs: text(plan.carbs),
      basis: typeof plan.basis === "string" ? plan.basis.slice(0, 2000) : null,
    },
  };
}
