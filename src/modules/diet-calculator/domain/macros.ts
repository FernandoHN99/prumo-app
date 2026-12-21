import {
  ACTIVITY_LEVELS,
  KCAL_PER_GRAM,
  KCAL_PER_KG,
  TOLERANCE_KCAL,
  type ActivityKey,
  type Coefficients,
  type Goal,
  type Sex,
} from "@/modules/diet-calculator/domain/parameters";

// Contas da calculadora de dieta (spec 135), na ordem da tela de perfil do NutrIA: TMB pela Mifflin–St Jeor,
// gasto diário pelo fator de atividade, meta pelo objetivo, proteína e gordura por g/kg e o carboidrato que
// fecha a meta. Cada etapa é arredondada a inteiros antes da seguinte, como no NutrIA.

export type Body = { sex: Sex; age: number; weightKg: number; heightCm: number };
export type Profile = Body & { activity: ActivityKey; goal: Goal };

/** Gramas de cada macro; `null` é o campo vazio (conta como zero). */
export type Macros = { protein: number | null; fat: number | null; carbs: number | null };
export type FilledMacros = { protein: number; fat: number; carbs: number };

export type Targets =
  | { ok: true; bmr: number; tdee: number; goalKcal: number; macros: FilledMacros }
  | { ok: false; reason: "protein-fat-over-goal"; goalKcal: number; proteinFatKcal: number };

export type DistributionState = "reached" | "missing" | "over";

/** Taxa metabólica basal (Mifflin–St Jeor), sem arredondar. */
export function basalMetabolicRate({ sex, age, weightKg, heightCm }: Body) {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
}

export function activityFactor(activity: ActivityKey) {
  return ACTIVITY_LEVELS.find((level) => level.key === activity)?.factor ?? 1.2;
}

export function proteinPerKg(goal: Goal, coefficients: Coefficients) {
  if (goal === "gain") return coefficients.proteinGain;
  return goal === "loss" ? coefficients.proteinLoss : coefficients.proteinMaintain;
}

export function fatPerKg(sex: Sex, coefficients: Coefficients) {
  return sex === "male" ? coefficients.fatMale : coefficients.fatFemale;
}

/** A sugestão de "Calcular metas": TMB, gasto diário, meta e os três macros. */
export function calculateTargets(profile: Profile, coefficients: Coefficients): Targets {
  const bmr = Math.round(basalMetabolicRate(profile));
  const tdee = Math.round(bmr * activityFactor(profile.activity));
  const goalKcal = Math.round(
    profile.goal === "loss"
      ? tdee * (1 - coefficients.deficitPercent / 100)
      : profile.goal === "gain"
        ? tdee + coefficients.surplusKcal
        : tdee,
  );
  const protein = Math.round(profile.weightKg * proteinPerKg(profile.goal, coefficients));
  const fat = Math.round(profile.weightKg * fatPerKg(profile.sex, coefficients));
  const proteinFatKcal = protein * KCAL_PER_GRAM.protein + fat * KCAL_PER_GRAM.fat;

  if (proteinFatKcal > goalKcal) {
    return { ok: false, reason: "protein-fat-over-goal", goalKcal, proteinFatKcal };
  }

  const carbs = Math.round((goalKcal - proteinFatKcal) / KCAL_PER_GRAM.carbs);

  return { ok: true, bmr, tdee, goalKcal, macros: { protein, fat, carbs } };
}

/** Calorias de uma distribuição: 4 × proteína + 9 × gordura + 4 × carboidrato. */
export function macroKcal({ protein, fat, carbs }: Macros) {
  return (protein ?? 0) * KCAL_PER_GRAM.protein + (fat ?? 0) * KCAL_PER_GRAM.fat + (carbs ?? 0) * KCAL_PER_GRAM.carbs;
}

/**
 * Até quantos gramas cabe cada macro com os outros dois fixos. Arredondado para baixo e com a mesma folga da
 * "meta atingida" (o NutrIA arredondava ao mais próximo): preencher o máximo nunca leva a "passou da meta", e a
 * sugestão, que pode somar 1 ou 2 kcal acima por arredondamento, cabe no próprio limite.
 */
export function macroLimits(goalKcal: number, macros: Macros): FilledMacros {
  const room = goalKcal + TOLERANCE_KCAL - 1;
  const limit = (key: keyof FilledMacros) => {
    const others = macroKcal({ ...macros, [key]: 0 });
    return Math.max(0, Math.floor((room - others) / KCAL_PER_GRAM[key]));
  };

  return { protein: limit("protein"), fat: limit("fat"), carbs: limit("carbs") };
}

/** O indicador "X de Y kcal": a diferença é o que falta (positiva) ou o que passou (negativa). */
export function distributionStatus(goalKcal: number, macros: Macros) {
  const total = macroKcal(macros);
  const difference = goalKcal - total;
  const state: DistributionState =
    Math.abs(difference) < TOLERANCE_KCAL ? "reached" : difference > 0 ? "missing" : "over";

  return { total, difference, state };
}

/**
 * Qual campo o "Completar" preenche: o único vazio (a pessoa está distribuindo e falta só ele); com os três
 * preenchidos, o carboidrato, que fecha a meta no cálculo; com dois ou três vazios, nenhum.
 */
export function completionTarget(macros: Macros): keyof FilledMacros | null {
  const empty = (Object.keys(KCAL_PER_GRAM) as (keyof FilledMacros)[]).filter((key) => macros[key] === null);
  if (empty.length === 0) return "carbs";
  return empty.length === 1 ? empty[0] : null;
}

/**
 * Põe no campo o que falta para a meta, com o mesmo arredondamento de "Calcular metas" (ao mais próximo) e sem
 * passar do limite "até N g": completar o carboidrato vazio dá o mesmo número da sugestão.
 */
export function completeWith(goalKcal: number, macros: Macros, key: keyof FilledMacros): Macros {
  const { difference } = distributionStatus(goalKcal, macros);
  const current = macros[key] ?? 0;
  const extra = Math.max(0, Math.round(difference / KCAL_PER_GRAM[key]));

  return { ...macros, [key]: Math.min(current + extra, Math.max(current, macroLimits(goalKcal, macros)[key])) };
}

/** Variação de peso estimada por semana, em kg (negativa na perda). Estimativa grosseira: 7.700 kcal por kg. */
export function weeklyWeightChangeKg(goalKcal: number, tdee: number) {
  return Math.round((((goalKcal - tdee) * 7) / KCAL_PER_KG) * 100) / 100 || 0;
}
