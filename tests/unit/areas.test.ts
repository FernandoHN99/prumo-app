import assert from "node:assert/strict";
import { test } from "node:test";

import { AREA_TOGGLES, AREA_MODULES_ALL, DEFAULT_MODULES, isAreaModule } from "@/modules/access/domain/area-toggles";
import { areaOfPage, areasFor, findPage, homeHref, SETTINGS_PAGE } from "@/modules/access/domain/areas";

// Spec 110: a barra lateral é uma árvore de áreas e subpáginas, filtrada pelas
// concessões do usuário. O servidor continua recusando o que não é dele (404);
// aqui só se confere o que o menu mostra.

const keys = (modules: Parameters<typeof areasFor>[0]) =>
  areasFor(modules).map((area) => `${area.key}:${area.pages.map((page) => page.key).join(",")}`);

test("sem nenhuma área ligada o menu não tem áreas (spec 121)", () => {
  assert.deepEqual(keys([]), []);
});

test("quem liga só Investimentos e CLT × PJ vê Visão geral, Posições e Projeção, sem Previdência", () => {
  assert.deepEqual(keys(["INVESTMENTS", "CLT_PJ"]), ["investments:overview,positions,projection", "clt-pj:clt-pj"]);
});

test("a concessão PENSION põe a Previdência dentro de Investimentos, não numa área própria", () => {
  assert.deepEqual(keys(["INVESTMENTS", "PENSION"]), ["investments:overview,positions,projection,pension"]);
});

test("a Previdência não aparece com Investimentos desligado, mesmo ligada", () => {
  assert.deepEqual(keys(["PENSION"]), []);
});

test("Renda traz Entradas e saídas, Horas extras e Gastos familiares", () => {
  assert.deepEqual(keys(["INVESTMENTS", "FAMILY_EXPENSES", "INCOME", "PENSION", "CLT_PJ"]), [
    "investments:overview,positions,projection,pension",
    "income:income,overtime,family-expenses",
    "clt-pj:clt-pj",
  ]);
});

test("cada tela de Renda confere a própria concessão", () => {
  assert.deepEqual(keys(["INCOME"]), ["income:income,overtime"]);
  assert.deepEqual(keys(["FAMILY_EXPENSES"]), ["income:family-expenses"]);
});

test("a primeira subpágina de cada área é a de entrada", () => {
  const [investments, income, cltPj] = areasFor(["INVESTMENTS", "FAMILY_EXPENSES", "INCOME", "CLT_PJ"]);

  assert.equal(investments.pages[0].href, "/");
  assert.equal(income.pages[0].href, "/recebimentos");
  assert.equal(cltPj.pages[0].href, "/clt-pj");
});

test("CLT × PJ é uma ferramenta opcional: grupo Ferramentas, ligada pelo usuário (spec 121)", () => {
  const cltPj = areasFor(["CLT_PJ"]).find((area) => area.key === "clt-pj");

  assert.equal(cltPj?.group, "Ferramentas");
  assert.equal(cltPj?.module, "CLT_PJ");
  assert.equal(areaOfPage(areasFor(["CLT_PJ"]), "clt-pj")?.key, "clt-pj");
  assert.equal(areaOfPage(areasFor([]), "clt-pj"), undefined);
});

test("áreaOfPage acha a área de cada tela, e a Configuração não pertence a nenhuma", () => {
  const areas = areasFor(["INVESTMENTS", "FAMILY_EXPENSES", "INCOME", "PENSION"]);

  assert.equal(areaOfPage(areas, "pension")?.key, "investments");
  assert.equal(areaOfPage(areas, "overtime")?.key, "income");
  assert.equal(areaOfPage(areas, "family-expenses")?.key, "income");
  assert.equal(areaOfPage(areas, SETTINGS_PAGE.key), undefined);
});

test("uma tela fora das concessões não acha área", () => {
  assert.equal(areaOfPage(areasFor([]), "pension"), undefined);
  assert.equal(areaOfPage(areasFor([]), "overtime"), undefined);
});

test("findPage devolve o nome da área e da tela para a trilha, e a Configuração só a tela", () => {
  const positions = findPage("positions");
  assert.deepEqual([positions.area?.label, positions.page.label], ["Investimentos", "Posições"]);

  const overtime = findPage("overtime");
  assert.deepEqual([overtime.area?.label, overtime.page.label], ["Renda", "Horas extras"]);

  const cltPj = findPage("clt-pj");
  assert.deepEqual([cltPj.area?.label, cltPj.page.href], ["CLT × PJ", "/clt-pj"]);

  const settings = findPage("settings");
  assert.equal(settings.area, undefined);
  assert.equal(settings.page.label, "Configuração");
});

test("Saúde só aparece com a concessão HEALTH, num grupo próprio entre Finanças e Ferramentas (spec 120)", () => {
  assert.equal(areasFor([]).some((area) => area.key === "medications"), false);
  assert.deepEqual(keys(["INVESTMENTS", "HEALTH", "CLT_PJ"]), ["investments:overview,positions,projection", "medications:medications", "clt-pj:clt-pj"]);
  assert.deepEqual(keys(["HEALTH"]), ["medications:medications"]);

  const medications = areasFor(["HEALTH"]).find((area) => area.key === "medications");

  assert.equal(medications?.group, "Saúde");
  assert.equal(medications?.module, "HEALTH");
  assert.equal(medications?.pages[0].href, "/remedios");
  assert.equal(areaOfPage(areasFor(["HEALTH"]), "medications")?.key, "medications");
  assert.equal(areaOfPage(areasFor([]), "medications"), undefined);
});

test("a Dieta fica em Saúde depois de Remédios, com Visão geral e Dietas, só com a concessão DIET (spec 137)", () => {
  assert.equal(areasFor(["HEALTH"]).some((area) => area.key === "diet"), false);
  assert.deepEqual(keys(["HEALTH", "DIET"]), ["medications:medications", "diet:diet-overview,diet-checkins,diet-compare"]);
  assert.deepEqual(keys(["DIET"]), ["diet:diet-overview,diet-checkins,diet-compare"]);

  const diet = areasFor(["DIET"]).find((area) => area.key === "diet");

  assert.equal(diet?.group, "Saúde");
  assert.deepEqual(diet?.pages.map((page) => page.href), ["/dieta", "/dieta/check-ins", "/dieta/comparacao"]);
  assert.equal(homeHref(["DIET"]), "/dieta");
  assert.equal(areaOfPage(areasFor(["DIET"]), "diet-checkins")?.key, "diet");
  assert.equal(AREA_TOGGLES.find((toggle) => toggle.module === "DIET")?.group, "Saúde");
  assert.equal(DEFAULT_MODULES.includes("DIET"), false);
});

test("uma tela só existe com a própria concessão: as demais não abrem nada (spec 121)", () => {
  const modulesOf = (modules: Parameters<typeof areasFor>[0]) =>
    [...new Set(areasFor(modules).flatMap((entry) => entry.pages.map((page) => page.module ?? entry.module)))];

  for (const area of AREA_MODULES_ALL) {
    const others = AREA_MODULES_ALL.filter((module) => module !== area);

    // Previdência é tela de Investimentos: sozinha não mostra nada.
    assert.deepEqual(modulesOf([area]), area === "PENSION" ? [] : [area]);
    assert.equal(modulesOf(others).includes(area), false);
  }
});

test("a entrada / leva à primeira tela da primeira área ligada, ou à Configuração sem nenhuma", () => {
  assert.equal(homeHref([]), "/configuracao");
  assert.equal(homeHref(["HEALTH", "CLT_PJ"]), "/remedios");
  assert.equal(homeHref(["CLT_PJ"]), "/clt-pj");
  assert.equal(homeHref(["FAMILY_EXPENSES", "INCOME"]), "/recebimentos");
  assert.equal(homeHref(["FAMILY_EXPENSES"]), "/gastos-familiares");
  assert.equal(homeHref(["INVESTMENTS"]), "/");
});

test("o catálogo da Configuração cobre toda concessão, sem repetir, e a conta nova traz a base antiga", () => {
  assert.deepEqual([...AREA_MODULES_ALL].sort(), ["CLT_PJ", "DIET", "DIET_CALCULATOR", "FAMILY_EXPENSES", "HEALTH", "INCOME", "INVESTMENTS", "PENSION", "RECOVERY", "TRAINING"]);
  assert.equal(new Set(AREA_MODULES_ALL).size, AREA_MODULES_ALL.length);
  assert.deepEqual([...DEFAULT_MODULES].sort(), ["CLT_PJ", "DIET_CALCULATOR", "INVESTMENTS"]);
  assert.equal(AREA_TOGGLES.find((toggle) => toggle.module === "PENSION")?.requires, "INVESTMENTS");
  assert.equal(isAreaModule("HEALTH"), true);
  assert.equal(isAreaModule("ADMIN"), false);
  assert.equal(isAreaModule(""), false);
});

test("a concessão de Saúde não abre as demais áreas, nem as demais abrem Saúde", () => {
  assert.deepEqual(keys(["HEALTH"]).filter((entry) => entry.startsWith("income")), []);
  assert.equal(areasFor(["FAMILY_EXPENSES", "INCOME", "PENSION"]).some((area) => area.key === "medications"), false);
});
