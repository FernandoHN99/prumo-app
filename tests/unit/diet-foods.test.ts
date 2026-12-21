import assert from "node:assert/strict";
import { test } from "node:test";

import { macrosOfParts, referenceOfParts, similarFoods, type CatalogFood } from "@/modules/diet/domain/foods";

const food = (name: string, source: string, sourceCode: string | null, sourceName: string, kcal: number, proteinG = 0, carbsG = 0, fatG = 0): CatalogFood => ({ id: name, name, source, sourceCode, sourceName, kcal, proteinG, carbsG, fatG });
const egg = food("Ovo inteiro cozido", "TACO", "488", "Ovo, de galinha, inteiro, cozido/10minutos", 145.7, 13.3, 0.6, 9.5);
const white = food("Clara de ovo cozida", "TACO", "486", "Ovo, de galinha, clara, cozida/10minutos", 59.44, 13.45, 0, 0.09);
const cottage = food("Queijo cottage", "TBCA", "BRC0158G", "Queijo cottage", 116, 9.7, 3.2, 7.1);

test("as calorias saem dos gramas de cada alimento do cadastro", () => {
  // 50 g de ovo + 150 g de clara + 30 g de cottage.
  assert.deepEqual(macrosOfParts([{ food: egg, grams: 50 }, { food: white, grams: 150 }, { food: cottage, grams: 30 }]), { kcal: 196.8, proteinG: 29.7, carbsG: 1.3, fatG: 7 });
});

test("a referência mostra o código, os gramas do item composto e a fonte que difere", () => {
  assert.deepEqual(referenceOfParts([{ food: egg, grams: 50 }]), { source: "TACO", name: egg.sourceName });
  assert.deepEqual(referenceOfParts([{ food: egg, grams: 50 }, { food: cottage, grams: 30 }], "queijo sem quantidade: 30 g"), {
    source: "TACO",
    name: "50 g de Ovo, de galinha, inteiro, cozido/10minutos + 30 g de Queijo cottage (BRC0158G) [TBCA] (queijo sem quantidade: 30 g)",
  });
});

test("um alimento parecido é achado pelo nome ou pelo nome na fonte, sem caixa, acento nem plural", () => {
  const foods = [egg, white, cottage];
  assert.deepEqual(similarFoods({ name: "Ovos mexidos", sourceName: "Egg, scrambled" }, foods).map((item) => item.name), [egg.name, white.name]);
  assert.deepEqual(similarFoods({ name: "QUEIJO minas", sourceName: "Queijo, minas" }, foods).map((item) => item.name), [cottage.name]);
  assert.deepEqual(similarFoods({ name: "Banana", sourceName: "Banana, prata" }, foods), []);
});
