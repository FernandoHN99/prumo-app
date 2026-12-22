// Parâmetros da calculadora de dieta (spec 135), os mesmos da tela de perfil do NutrIA, o TCC do usuário
// (`frontend/src/config/variaveis.ts` e `DadosPerfilScreen.tsx`). Os coeficientes são o padrão do botão
// "Ajustes": o usuário pode trocá-los na tela.

export type Sex = "male" | "female";
export type Goal = "loss" | "maintain" | "gain";
export type ActivityKey = "sedentary" | "light" | "moderate" | "intense" | "extreme";

export type ActivityLevel = { key: ActivityKey; label: string; factor: number; hint: string };

/** Fator que multiplica a TMB para chegar ao gasto diário. */
export const ACTIVITY_LEVELS: readonly ActivityLevel[] = [
  { key: "sedentary", label: "Sedentário", factor: 1.2, hint: "Exercício mínimo" },
  { key: "light", label: "Leve", factor: 1.375, hint: "1 a 3 dias por semana" },
  { key: "moderate", label: "Moderado", factor: 1.55, hint: "3 a 5 dias por semana" },
  { key: "intense", label: "Intenso", factor: 1.725, hint: "6 a 7 dias por semana" },
  { key: "extreme", label: "Muito intenso", factor: 1.9, hint: "Atleta, 2 vezes por dia" },
];

export const GOALS: readonly { key: Goal; label: string }[] = [
  { key: "loss", label: "Perder" },
  { key: "maintain", label: "Manter" },
  { key: "gain", label: "Ganhar" },
];

export type Coefficients = {
  /** Proteína em g por kg de peso atual, por objetivo. */
  proteinLoss: number;
  proteinMaintain: number;
  proteinGain: number;
  /** Gordura em g por kg de peso atual, por sexo. */
  fatMale: number;
  fatFemale: number;
  /** Na perda, a meta é o gasto menos este percentual. */
  deficitPercent: number;
  /** No ganho, a meta é o gasto mais estas calorias. */
  surplusKcal: number;
};

export const DEFAULT_COEFFICIENTS: Coefficients = {
  proteinLoss: 2.5,
  proteinMaintain: 2.5,
  proteinGain: 2.1,
  fatMale: 0.6,
  fatFemale: 0.9,
  deficitPercent: 20,
  surplusKcal: 300,
};

export const KCAL_PER_GRAM = { protein: 4, fat: 9, carbs: 4 } as const;

/** A distribuição fecha a meta com diferença menor que isto (regra do NutrIA: 1 g de proteína ou carboidrato). */
export const TOLERANCE_KCAL = 4;

/** Estimativa usual de calorias por kg de peso corporal, só para o "≈ kg por semana". */
export const KCAL_PER_KG = 7700;

/** Faixas aceitas no perfil (spec 135). */
export const PROFILE_LIMITS = {
  age: { min: 15, max: 100 },
  weightKg: { min: 30, max: 300 },
  heightCm: { min: 100, max: 250 },
} as const;

/** Faixas aceitas nos ajustes. */
export const COEFFICIENT_LIMITS: Record<keyof Coefficients, { min: number; max: number }> = {
  proteinLoss: { min: 0, max: 5 },
  proteinMaintain: { min: 0, max: 5 },
  proteinGain: { min: 0, max: 5 },
  fatMale: { min: 0, max: 5 },
  fatFemale: { min: 0, max: 5 },
  deficitPercent: { min: 0, max: 50 },
  surplusKcal: { min: 0, max: 1500 },
};
