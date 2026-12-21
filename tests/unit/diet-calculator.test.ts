import assert from "node:assert/strict";
import { test } from "node:test";

import {
  basalMetabolicRate,
  calculateTargets,
  completeWith,
  completionTarget,
  distributionStatus,
  macroKcal,
  macroLimits,
  weeklyWeightChangeKg,
} from "@/modules/diet-calculator/domain/macros";
import { ACTIVITY_LEVELS, DEFAULT_COEFFICIENTS } from "@/modules/diet-calculator/domain/parameters";

// Spec 135: a calculadora de dieta, com as regras da tela de perfil do NutrIA (Mifflin–St Jeor,
// fatores de atividade, meta por objetivo, proteína e gordura por g/kg e carboidrato que fecha a meta).
// Os valores esperados saem de contas feitas à mão, não do próprio código.

const man = { sex: "male", age: 30, weightKg: 80, heightCm: 180 } as const;
const woman = { sex: "female", age: 25, weightKg: 60, heightCm: 165 } as const;

test("TMB pela Mifflin–St Jeor: +5 para homem e −161 para mulher", () => {
  assert.equal(basalMetabolicRate(man), 1780);
  assert.equal(basalMetabolicRate(woman), 1345.25);
});

test("os cinco fatores de atividade do NutrIA", () => {
  assert.deepEqual(
    ACTIVITY_LEVELS.map((level) => level.factor),
    [1.2, 1.375, 1.55, 1.725, 1.9],
  );
});

test("perda: 80% do gasto; proteína 2,5 g/kg, gordura 0,6 g/kg (homem) e o carboidrato fecha a meta", () => {
  const result = calculateTargets({ ...man, activity: "moderate", goal: "loss" }, DEFAULT_COEFFICIENTS);

  assert.deepEqual(result, {
    ok: true,
    bmr: 1780,
    tdee: 2759,
    goalKcal: 2207,
    macros: { protein: 200, fat: 48, carbs: 244 },
  });
});

test("ganho: gasto + 300 kcal; proteína 2,1 g/kg e gordura 0,9 g/kg (mulher)", () => {
  const result = calculateTargets({ ...woman, activity: "sedentary", goal: "gain" }, DEFAULT_COEFFICIENTS);

  assert.deepEqual(result, {
    ok: true,
    bmr: 1345,
    tdee: 1614,
    goalKcal: 1914,
    macros: { protein: 126, fat: 54, carbs: 231 },
  });
});

test("manutenção: a meta é o gasto", () => {
  const result = calculateTargets({ ...man, activity: "sedentary", goal: "maintain" }, DEFAULT_COEFFICIENTS);

  assert.equal(result.ok && result.goalKcal, 2136);
});

test("os coeficientes dos Ajustes entram na conta", () => {
  const result = calculateTargets(
    { ...man, activity: "moderate", goal: "loss" },
    { ...DEFAULT_COEFFICIENTS, deficitPercent: 10, proteinLoss: 2 },
  );

  // 2759 × 0,9 = 2483,1 → 2483; proteína 160 g (640 kcal), gordura 48 g (432 kcal); (2483 − 1072) / 4 = 352,75 → 353.
  assert.deepEqual(result.ok && result.macros, { protein: 160, fat: 48, carbs: 353 });
  assert.equal(result.ok && result.goalKcal, 2483);
});

test("proteína e gordura acima da meta: erro com os números, sem carboidrato negativo", () => {
  const result = calculateTargets(
    { ...woman, activity: "sedentary", goal: "loss" },
    { ...DEFAULT_COEFFICIENTS, proteinLoss: 5, fatFemale: 2 },
  );

  // Meta 1614 × 0,8 = 1291; proteína 300 g = 1200 kcal, gordura 120 g = 1080 kcal.
  assert.deepEqual(result, { ok: false, reason: "protein-fat-over-goal", goalKcal: 1291, proteinFatKcal: 2280 });
});

test("o exemplo da conversa: 150/60/215 fecha 2.000 kcal; com 195 g de carboidrato faltam 80 e a proteína vai até 170", () => {
  assert.equal(macroKcal({ protein: 150, fat: 60, carbs: 215 }), 2000);

  const edited = { protein: 150, fat: 60, carbs: 195 };
  assert.deepEqual(distributionStatus(2000, edited), { total: 1920, difference: 80, state: "missing" });
  assert.deepEqual(macroLimits(2000, edited), { protein: 170, fat: 69, carbs: 215 });

  assert.deepEqual(distributionStatus(2000, { ...edited, protein: 170 }), { total: 2000, difference: 0, state: "reached" });
});

test("limites para baixo, com a folga da tolerância: preencher o máximo nunca passa da meta", () => {
  // Cabem até 2001 + 3 − 600 − 540 = 864 kcal de carboidrato: 216 g, e o total fica 3 kcal acima (atingida).
  const limits = macroLimits(2001, { protein: 150, fat: 60, carbs: null });
  assert.equal(limits.carbs, 216);
  assert.equal(distributionStatus(2001, { protein: 150, fat: 60, carbs: 216 }).state, "reached");
  // Cabem até 2004 − 600 − 860 = 544 kcal de gordura: 60,4 g → 60.
  assert.equal(macroLimits(2001, { protein: 150, fat: null, carbs: 215 }).fat, 60);
  // A sugestão que soma 1 kcal acima (200/48/244 em 2.207) cabe nos próprios limites.
  assert.deepEqual(macroLimits(2207, { protein: 200, fat: 48, carbs: 244 }), { protein: 200, fat: 48, carbs: 244 });
  // Nada sobra: o limite é zero, nunca negativo.
  assert.equal(macroLimits(500, { protein: 150, fat: 60, carbs: null }).carbs, 0);
});

test("tolerância do NutrIA: 3 kcal de diferença já é meta atingida; 4 não", () => {
  assert.equal(distributionStatus(2003, { protein: 150, fat: 60, carbs: 215 }).state, "reached");
  assert.equal(distributionStatus(1997, { protein: 150, fat: 60, carbs: 215 }).state, "reached");
  assert.equal(distributionStatus(2004, { protein: 150, fat: 60, carbs: 215 }).state, "missing");
  assert.equal(distributionStatus(1996, { protein: 150, fat: 60, carbs: 215 }).state, "over");
});

test("campos vazios contam como zero no total", () => {
  assert.deepEqual(distributionStatus(2000, { protein: null, fat: null, carbs: null }), {
    total: 0,
    difference: 2000,
    state: "missing",
  });
});

test("completar usa o mesmo arredondamento do cálculo e cabe no limite (caso do usuário: 27 anos, 71,6 kg, 177 cm)", () => {
  const result = calculateTargets(
    { sex: "male", age: 27, weightKg: 71.6, heightCm: 177, activity: "moderate", goal: "loss" },
    DEFAULT_COEFFICIENTS,
  );
  // TMB 1692, gasto 2623, meta 2098; proteína 179 g e gordura 43 g somam 1.103 kcal; sobram 995 = 248,75 g → 249.
  assert.deepEqual(result.ok && result.macros, { protein: 179, fat: 43, carbs: 249 });

  const emptied = { protein: 179, fat: 43, carbs: null };
  assert.equal(macroLimits(2098, emptied).carbs, 249);
  assert.equal(completeWith(2098, emptied, "carbs").carbs, 249);
});

test("completar fecha a meta pelo campo escolhido, sem passar do limite", () => {
  assert.deepEqual(completeWith(2000, { protein: 150, fat: 60, carbs: 195 }, "carbs"), { protein: 150, fat: 60, carbs: 215 });
  // Faltam 7 kcal: 1,75 g → 2 g, e o total fica 1 kcal acima (dentro da tolerância).
  const completed = completeWith(2007, { protein: 150, fat: 60, carbs: 215 }, "carbs");
  assert.equal(completed.carbs, 217);
  assert.equal(distributionStatus(2007, completed).state, "reached");
  // Proteína vazia: ela recebe o que falta (2.000 − 540 − 860 = 600 kcal = 150 g).
  assert.equal(completeWith(2000, { protein: null, fat: 60, carbs: 215 }, "protein").protein, 150);
  // Gordura vazia: 541 kcal = 60,1 g → 60.
  assert.equal(completeWith(2001, { protein: 150, fat: null, carbs: 215 }, "fat").fat, 60);
});

test("qual campo completar: o único vazio; nenhum vazio, o carboidrato; dois ou três vazios, nenhum", () => {
  assert.equal(completionTarget({ protein: 150, fat: 60, carbs: 195 }), "carbs");
  assert.equal(completionTarget({ protein: null, fat: 60, carbs: 195 }), "protein");
  assert.equal(completionTarget({ protein: 150, fat: null, carbs: 195 }), "fat");
  assert.equal(completionTarget({ protein: 150, fat: 60, carbs: null }), "carbs");
  assert.equal(completionTarget({ protein: null, fat: null, carbs: 195 }), null);
  assert.equal(completionTarget({ protein: null, fat: null, carbs: null }), null);
});

test("variação de peso estimada por semana: 7.700 kcal por kg", () => {
  // Déficit de 550 kcal por dia: 3.850 por semana, meio quilo.
  assert.equal(weeklyWeightChangeKg(2200, 2750), -0.5);
  assert.equal(weeklyWeightChangeKg(2000, 2000), 0);
});
