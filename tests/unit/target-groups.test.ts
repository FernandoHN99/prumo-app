import assert from "node:assert/strict";
import { test } from "node:test";

import { isGroupComplete } from "@/modules/portfolio/presentation/target-groups";

const classes: Record<string, number> = { Caixa: 33, Cripto: 34, "Renda Variável": 33 };
const classPercent = (assetClass: string) => classes[assetClass] ?? 0;

test("grupo com 100% vale; com outra soma, não", () => {
  assert.equal(isGroupComplete("STRATEGY", 100, classPercent, 0.01), true);
  assert.equal(isGroupComplete("STRATEGY", 90, classPercent, 0.01), false);
});

test("detalhe de uma classe sem meta pode ficar vazio (spec 140)", () => {
  // Carteira sem renda fixa: a matriz da renda fixa a 0% não impede salvar.
  assert.equal(isGroupComplete("FIXED_INCOME", 0, classPercent, 0.01), true);
  assert.equal(isGroupComplete("CLASS_CURRENCY:Renda Fixa", 0, classPercent, 0.01), true);
  // Mas metade preenchida continua errada, e a classe com meta exige 100%.
  assert.equal(isGroupComplete("FIXED_INCOME", 40, classPercent, 0.01), false);
  assert.equal(isGroupComplete("VARIABLE_INCOME", 0, classPercent, 0.01), false);
  // Grupos que não detalham classe nunca ficam vazios.
  assert.equal(isGroupComplete("STRATEGY", 0, classPercent, 0.01), false);
});
