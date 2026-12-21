import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";

// Spec 137, fase 5, no banco: o resumo, o detalhe e as gravações da Dieta pelo MCP, com as regras da tela, a área ligada
// conferida em toda chamada, o dono das linhas, o "antes e depois" e as duas etapas. Só num schema descartável.
const schema = databaseSchema(process.env.DATABASE_URL ?? "");
const isolated = schema !== "public" && schema === (process.env.DIET_TEST_SCHEMA ?? "teste");
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const alice = randomUUID();
const bob = randomUUID();
const carol = randomUUID(); // escopo de escrita, mas sem a área Dieta
const users = [alice, bob, carol];

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({ data: users.map((id) => ({ id, name: "teste", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({ data: [{ userId: alice, module: "DIET" }, { userId: bob, module: "DIET" }, { userId: carol, module: "HEALTH" }] });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: users } } });
  await prisma.$disconnect();
});

const principal = (userId: string, scope = "leitura escrita"): McpPrincipal => ({ connectionId: randomUUID(), userId, clientId: randomUUID(), clientName: "teste", scope });

/** A resposta de uma ferramenta, já em JSON: o formato varia por ferramenta, então o teste a lê por caminho. */
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(who: McpPrincipal, name: string, args: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, who);
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: (result.isError ? {} : JSON.parse(text)) as Reply };
}

async function ok(who: McpPrincipal, name: string, args: unknown) {
  const reply = await call(who, name, args);
  assert.equal(reply.isError, false, `${name}: ${reply.text}`);
  return reply.data;
}

const PLAN = randomUUID();
const FIRST = randomUUID();
const structure = {
  dayTypes: [{ key: "m", label: "Médio", daysPerCycle: 1 }, { key: "b", label: "Baixo", daysPerCycle: 3 }],
  meals: [
    { name: "Refeição 1", items: [{ dayType: "m", food: "Arroz", quantity: 100, unit: "G" }, { dayType: "b", food: "Batata", quantity: 100, unit: "G" }] },
  ],
};

test("cadastrar a dieta do PDF, preencher os macros e ler de volta", { skip: !isolated }, async () => {
  const created = await ok(principal(alice), "salvar_dieta", { requestId: PLAN, label: "D26", startDate: "2026-11-25", coachFeedback: "Continue", sourceText: "texto do pdf", structure });
  assert.equal(created.id, PLAN);
  assert.equal(created.mudancas.dietas.incluidas[0].textoDoPdf, "12 caracteres");
  assert.ok(!JSON.stringify(created).includes(alice));

  // Repetir o mesmo pedido não duplica; alterar só um campo mantém os outros.
  await ok(principal(alice), "salvar_dieta", { requestId: PLAN, label: "D26", startDate: "2026-11-25", coachFeedback: "Continue", sourceText: "texto do pdf", structure });
  assert.equal(await prisma.dietPlan.count({ where: { userId: alice } }), 1);
  const changed = await ok(principal(alice), "salvar_dieta", { id: PLAN, waterLiters: "4,5", cardio: "30 min" });
  assert.equal(changed.mudancas.dietas.alteradas[0].depois.coachFeedback, "Continue");
  assert.equal(await prisma.dietMealItem.count({ where: { planId: PLAN } }), 2, "sem structure, as refeições ficam");

  const before = await ok(principal(alice, "leitura"), "detalhe_dieta", { rotulo: "d26" });
  const [arroz, batata] = before.refeicoes[0].alimentos;
  assert.deepEqual([arroz.tipoDeDia, arroz.macros, batata.tipoDeDia], ["Médio", null, "Baixo"]);
  assert.equal("textoOriginal" in before, false);
  assert.equal((await ok(principal(alice), "detalhe_dieta", { id: PLAN, textoOriginal: true })).textoOriginal, "texto do pdf");

  // Número de tabela digitado é recusado: sai do cadastro, onde cada alimento tem uma fonte só (spec 139).
  const typed = await call(principal(alice), "salvar_macros_dieta", { planId: PLAN, items: [{ id: arroz.id, kcal: 130, proteinG: 2, carbsG: 28, fatG: 0, referenceSource: "TBCA" }] });
  assert.match(typed.text, /cadastro de alimentos/);
  const RICE = randomUUID();
  const rice = { name: "Arroz branco cozido", source: "TACO", sourceCode: "3", sourceName: "Arroz, tipo 1, cozido", kcal: 128, proteinG: 2.5, carbsG: 28.1, fatG: 0.2 };
  await ok(principal(alice), "salvar_alimento_dieta", { requestId: RICE, ...rice });
  const potato = (await ok(principal(alice), "salvar_alimento_dieta", { requestId: randomUUID(), name: "Batata inglesa cozida", source: "TACO", sourceCode: "91", sourceName: "Batata, inglesa, cozida", kcal: 52, proteinG: 1.2, carbsG: 11.9, fatG: 0 })).id;
  for (const [fields, pattern] of [
    [{ ...rice, source: "TBCA", sourceCode: "BRC0001" }, /já está no cadastro/],
    [{ ...rice, name: "Branco" }, /já está no cadastro/],
    [{ ...rice, name: "Arroz agulhinha", source: "TBCA", sourceCode: "BRC0001" }, /distinct: true/],
    [{ ...rice, name: "Aveia", sourceCode: null, sourceName: "Aveia" }, /código do alimento/],
    [{ ...rice, name: "Aveia", sourceCode: "7", sourceName: "Aveia", carbsG: 100 }, /por 100 g/],
  ] as const) {
    assert.match((await call(principal(alice), "salvar_alimento_dieta", { requestId: randomUUID(), ...fields })).text, pattern);
  }
  assert.equal(await prisma.dietFood.count({ where: { userId: alice } }), 2);

  const filled = await ok(principal(alice), "salvar_macros_dieta", {
    planId: PLAN,
    // As calorias enviadas junto são ignoradas: valem as do cadastro.
    items: [{ id: arroz.id, kcal: 999, foods: [{ foodId: RICE, grams: 100 }] }, { id: batata.id, foods: [{ foodId: potato, grams: 100 }], foodsNote: "peso: já cozida" }],
  });
  assert.equal(filled.mudancas.alimentos.alteradas.length, 2);
  const plan = (await ok(principal(alice), "resumo_dieta", {})).dietas[0];
  assert.deepEqual([plan.mediaPorDia.kcal, plan.mediaPorDia.parcial, plan.tiposDeDia[0].kcal], [71, false, 128]); // (128 + 52×3) / 4
  const [, saved] = (await ok(principal(alice), "detalhe_dieta", { id: PLAN })).refeicoes[0].alimentos;
  assert.deepEqual([saved.fonte, saved.nomeNaFonte, saved.composicao], ["TACO", "Batata, inglesa, cozida (peso: já cozida)", [{ foodId: potato, alimento: "Batata inglesa cozida", gramas: 100 }]]);

  // Corrigir o alimento refaz as dietas que o usam, e só elas; a nota fica.
  const fixed = await ok(principal(alice), "salvar_alimento_dieta", { id: potato, kcal: 60, sourceName: "Batata cozida" });
  assert.match(JSON.stringify(fixed), /1 item recalculado/);
  const [first, again] = (await ok(principal(alice), "detalhe_dieta", { id: PLAN })).refeicoes[0].alimentos;
  assert.deepEqual([first.macros.kcal, again.macros.kcal, again.nomeNaFonte], [128, 60, "Batata cozida (peso: já cozida)"]);
  // Nem o alimento nem a dieta de outra pessoa servem.
  assert.equal((await call(principal(bob), "salvar_alimento_dieta", { id: RICE, kcal: 1 })).isError, true);
  assert.match((await call(principal(bob), "salvar_dieta", { requestId: randomUUID(), label: "B1", startDate: "2026-11-25", structure: { dayTypes: [], meals: [{ name: "R1", items: [{ food: "Arroz", foods: [{ foodId: RICE, grams: 10 }] }] }] } })).text, /não está no cadastro/);
});

test("check-ins, fase, evento e ajuste entram no resumo pelo número do check-in", { skip: !isolated }, async () => {
  await ok(principal(alice), "salvar_checkin", { requestId: FIRST, date: "2026-11-24", weightKg: 72.4, weightApprox: true });
  const second = await ok(principal(alice), "salvar_checkin", { requestId: randomUUID(), date: "2026-12-08", weightKg: "71,6", adherenceDiet: 8, sleep: "Bom", hunger: { baixo: 5 } });
  assert.match((await call(principal(alice), "salvar_checkin", { requestId: randomUUID(), date: "2026-12-08" })).text, new RegExp(`Já existe um check-in neste dia \\(id ${second.id}`));
  await ok(principal(alice), "salvar_checkin", { id: second.id, gut: "Regular" });

  await ok(principal(alice), "salvar_fase_dieta", { requestId: randomUUID(), name: "Cutting", kind: "CUTTING", startDate: "2026-11-01" });
  assert.match((await call(principal(alice), "salvar_fase_dieta", { requestId: randomUUID(), name: "Bulking", kind: "BULKING", startDate: "2026-12-01" })).text, /sobrepõe/);
  await ok(principal(alice), "salvar_evento_dieta", { requestId: randomUUID(), date: "2026-11-27", category: "TRAVEL", description: "Viagem" });
  await ok(principal(alice), "salvar_ajuste_dieta", { requestId: randomUUID(), planId: PLAN, date: "2026-11-28", kind: "Troca", description: "Arroz por batata" });

  const summary = await ok(principal(alice), "resumo_dieta", { numeros: [1] });
  assert.equal(summary.checkins.length, 1);
  const [period] = summary.checkins;
  assert.deepEqual([period.numero, period.dietas, period.fase, period.variacaoKg, period.gramasPorDia], [1, ["D26"], "CUTTING", -0.8, -57]);
  assert.deepEqual([period.comoFoi.notaDieta, period.comoFoi.sono, period.comoFoi.intestino, period.comoFoi.fome], [8, "Bom", "Regular", { baixo: 5 }]);
  assert.equal(period.eventos[0].descricao, "Viagem");
  assert.equal((await ok(principal(alice), "detalhe_dieta", { id: PLAN })).ajustes.length, 1);
});

test("corrigir os dados de uma foto não mexe no arquivo, e a foto de outra pessoa não serve", { skip: !isolated }, async () => {
  const photo = randomUUID();
  await prisma.dietPhoto.create({ data: { id: photo, userId: alice, checkInId: FIRST, takenOn: new Date("2026-11-24"), pose: "FRONT", fileKey: `users/${alice}/diet/${photo}.jpg`, contentType: "image/jpeg", bytes: 10 } });

  const saved = await ok(principal(alice), "salvar_foto_dieta", { id: photo, pose: "LEFT", takenOn: "2026-11-25", fasted: true, notes: "Em jejum" });
  assert.equal(saved.id, photo);
  const row = await prisma.dietPhoto.findUniqueOrThrow({ where: { id: photo } });
  assert.deepEqual([row.pose, row.takenOn.toISOString().slice(0, 10), row.fasted, row.notes, row.checkInId, row.bytes], ["LEFT", "2026-11-25", true, "Em jejum", FIRST, 10]);

  await ok(principal(alice), "salvar_foto_dieta", { id: photo, checkInId: null });
  assert.equal((await prisma.dietPhoto.findUniqueOrThrow({ where: { id: photo } })).checkInId, null);

  assert.match((await call(principal(alice), "salvar_foto_dieta", { id: photo })).text, /Nada para alterar/);
  assert.match((await call(principal(alice), "salvar_foto_dieta", { id: randomUUID(), pose: "BACK" })).text, /não encontrada/);
  assert.match((await call(principal(alice), "salvar_foto_dieta", { id: photo, checkInId: randomUUID() })).text, /Check-in não encontrado|não encontrad/i);
  assert.equal((await call(principal(bob), "salvar_foto_dieta", { id: photo, pose: "BACK" })).isError, true, "a foto é de outra pessoa");
  assert.equal((await prisma.dietPhoto.findUniqueOrThrow({ where: { id: photo } })).pose, "LEFT");
});

test("pedidos errados explicam o campo e não gravam", { skip: !isolated }, async () => {
  const total = await prisma.dietPlan.count({ where: { userId: alice } });
  for (const [name, args, pattern] of [
    ["salvar_dieta", { label: "D30", startDate: "2026-12-10" }, /id \(para alterar\) ou um requestId/],
    ["salvar_dieta", { requestId: randomUUID(), label: "D30" }, /início/],
    ["salvar_dieta", { requestId: randomUUID(), label: "d26", startDate: "2026-12-10" }, /Já existe uma dieta/],
    ["salvar_dieta", { id: randomUUID(), label: "D30" }, /não encontrada/],
    ["salvar_dieta", { id: PLAN }, /Nada para alterar/],
    ["salvar_checkin", { id: FIRST, adherenceDiet: 11 }, /adherenceDiet/],
    ["salvar_macros_dieta", { planId: PLAN, items: [{ id: randomUUID(), kcal: 1 }] }, /não pertence/],
    ["detalhe_dieta", { rotulo: "D99" }, /não encontrada/],
  ] as const) {
    const reply = await call(principal(alice), name, args);
    assert.equal(reply.isError, true, name);
    assert.match(reply.text, pattern);
  }
  assert.equal(await prisma.dietPlan.count({ where: { userId: alice } }), total);
});

test("sem a área, sem o escopo ou sem ser o dono, nada é lido nem gravado", { skip: !isolated }, async () => {
  for (const [name, args] of [
    ["resumo_dieta", {}],
    ["detalhe_dieta", { id: PLAN }],
    ["salvar_checkin", { requestId: randomUUID(), date: "2026-12-01" }],
    ["apagar_da_dieta", { tipo: "dieta", id: PLAN }],
  ] as const) {
    assert.match((await call(principal(carol), name, args)).text, /não está ligada/, name);
  }
  assert.match((await call(principal(alice, "leitura"), "salvar_checkin", { requestId: randomUUID(), date: "2026-12-01" })).text, /só tem permissão de leitura/);

  assert.deepEqual((await ok(principal(bob), "resumo_dieta", {})).checkins, []);
  for (const [name, args] of [
    ["detalhe_dieta", { id: PLAN }],
    ["salvar_dieta", { id: PLAN, title: "roubada" }],
    ["salvar_checkin", { id: FIRST, weightKg: 1 }],
    ["salvar_ajuste_dieta", { requestId: randomUUID(), planId: PLAN, date: "2026-11-28", kind: "x", description: "x" }],
    ["apagar_da_dieta", { tipo: "dieta", id: PLAN }],
  ] as const) {
    assert.equal((await call(principal(bob), name, args)).isError, true, name);
  }
  // Criar com o id de um registro alheio não o altera.
  assert.equal((await call(principal(bob), "salvar_checkin", { requestId: FIRST, date: "2026-11-24", weightKg: 50 })).isError, true);
  assert.equal((await prisma.dietCheckIn.findUniqueOrThrow({ where: { id: FIRST } })).weightKg?.toNumber(), 72.4);
});

test("apagar pede duas etapas, e as tabelas saem pelo catálogo sem o caminho dos arquivos", { skip: !isolated }, async () => {
  const first = await ok(principal(alice), "apagar_da_dieta", { tipo: "dieta", id: PLAN });
  assert.equal(first.nada_foi_alterado, true);
  assert.deepEqual([first.resumo.registro.label, first.resumo.registro.quantidades.items], ["D26", 2]);
  assert.equal(await prisma.dietPlan.count({ where: { id: PLAN } }), 1);
  assert.equal((await call(principal(alice), "apagar_da_dieta", { tipo: "checkin", id: FIRST, confirmacao: first.codigo_de_confirmacao })).isError, true, "o código só vale para o mesmo registro");

  const listing = await ok(principal(alice), "listar_tabelas", {});
  const names = listing.tabelas.map((table: Reply) => table.nome ?? table.tabela ?? table.name);
  assert.ok(names.includes("diet_meal_items"), JSON.stringify(names));
  const rows = await ok(principal(alice), "consultar_tabela", { tabela: "diet_plans" });
  assert.ok(!/fileKey|sourceText|normalizedLabel|userId/.test(JSON.stringify(rows)));

  await ok(principal(alice), "apagar_da_dieta", { tipo: "dieta", id: PLAN, confirmacao: first.codigo_de_confirmacao });
  assert.equal(await prisma.dietPlan.count({ where: { id: PLAN } }), 0);
});
