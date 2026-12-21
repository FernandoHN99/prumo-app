import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";

// Spec 120, fase 5, no banco: o resumo e as gravações de Saúde pelo MCP, com as mesmas regras da tela, a área ligada
// conferida em toda chamada (inclusive na primeira etapa das que apagam), o "antes e depois" e as duas etapas. Só roda
// no schema descartável `teste` (pnpm db:test-schema create teste).
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const alice = randomUUID();
const bob = randomUUID();
const carol = randomUUID(); // escopo de escrita, mas sem a área Saúde

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({
    data: [
      { id: alice, name: "Alice", email: `${alice}@example.test` },
      { id: bob, name: "Bob", email: `${bob}@example.test` },
      { id: carol, name: "Carol", email: `${carol}@example.test` },
    ],
  });
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "HEALTH" },
      { userId: bob, module: "HEALTH" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob, carol] } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: [alice, bob, carol] } } });
  await prisma.$disconnect();
});

const principalOf = (userId: string, scope: string): McpPrincipal => ({
  connectionId: randomUUID(),
  userId,
  clientId: randomUUID(),
  clientName: "teste",
  scope,
});
const writer = (userId: string) => principalOf(userId, "leitura escrita");
const reader = (userId: string) => principalOf(userId, "leitura");

async function rpc(principal: McpPrincipal, method: string, params?: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method, params }, principal);
  assert.equal(outcome.status, 200);
  return (outcome as { body: { result?: Record<string, unknown>; error?: { code: number } } }).body;
}

/** A resposta de uma ferramenta, já em JSON: o formato varia por ferramenta, então o teste a lê por caminho. */
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(principal: McpPrincipal, name: string, args: unknown) {
  const body = await rpc(principal, "tools/call", { name, arguments: args });
  const result = body.result as { content: { text: string }[]; isError?: boolean };
  const text = result.content[0].text;
  return { isError: result.isError === true, text, data: result.isError ? null : (JSON.parse(text) as Reply) };
}

const TOOLS = ["resumo_remedios", "salvar_remedio", "excluir_remedio", "registrar_doses", "corrigir_dose", "apagar_doses"];
let alprazolam = "";

const dose = (medicationId: string, takenAt: string, extra: Record<string, unknown> = {}) => ({
  requestId: randomUUID(),
  medicationId,
  takenAt,
  ...extra,
});

test("as ferramentas de Saúde aparecem na lista pelo escopo, com as que apagam anotadas", { skip: !isolated }, async () => {
  const names = ((await rpc(writer(alice), "tools/list")).result as { tools: { name: string; annotations: Record<string, boolean>; inputSchema: Reply }[] }).tools;
  const byName = new Map(names.map((tool) => [tool.name, tool]));

  for (const name of TOOLS) assert.ok(byName.has(name), name);
  assert.equal(byName.get("resumo_remedios")!.annotations.readOnlyHint, true);
  assert.equal(byName.get("excluir_remedio")!.annotations.destructiveHint, true);
  assert.equal(byName.get("apagar_doses")!.annotations.destructiveHint, true);
  assert.equal(byName.get("registrar_doses")!.annotations.destructiveHint, false);
  assert.ok(byName.get("registrar_doses")!.inputSchema.properties.doses, "o esquema de entrada é convertido");

  const readOnly = ((await rpc(reader(alice), "tools/list")).result as { tools: { name: string }[] }).tools.map((tool) => tool.name);
  assert.ok(readOnly.includes("resumo_remedios"));
  assert.ok(!readOnly.includes("registrar_doses"));
});

test("cadastrar, repetir o cadastro e alterar o remédio, com o antes e depois", { skip: !isolated }, async () => {
  const created = await call(writer(alice), "salvar_remedio", { name: "Alprazolam", defaultDose: "0,25", unit: "MG" });
  assert.equal(created.isError, false, created.text);
  alprazolam = created.data!.id;
  assert.equal(created.data!.mudancas.remedios.incluidas[0].dosePadrao, "0.250");

  const twice = await call(writer(alice), "salvar_remedio", { name: "alprazolam", defaultDose: 0.5, unit: "MG" });
  assert.equal(twice.isError, true);
  assert.match(twice.text, /Já existe um remédio/);

  const updated = await call(writer(alice), "salvar_remedio", { id: alprazolam, defaultDose: 0.5 });
  assert.equal(updated.isError, false, updated.text);
  assert.deepEqual(updated.data!.mudancas.remedios.alteradas[0].antes.dosePadrao, "0.250");
  assert.deepEqual(updated.data!.mudancas.remedios.alteradas[0].depois.dosePadrao, "0.500");
  assert.equal((await prisma.medication.findUniqueOrThrow({ where: { id: alprazolam } })).name, "Alprazolam", "o nome não mudou");

  const incomplete = await call(writer(alice), "salvar_remedio", { name: "Sem dose" });
  assert.equal(incomplete.isError, true);
  assert.match((await call(writer(alice), "salvar_remedio", { id: randomUUID() })).text, /não encontrado/);
  assert.match((await call(writer(alice), "salvar_remedio", { id: alprazolam })).text, /Nada para alterar/);
  await call(writer(alice), "salvar_remedio", { id: alprazolam, defaultDose: 0.25 });
});

test("registrar doses em lote: a hora é a de São Paulo, repetir o requestId não duplica e o lote é tudo ou nada", { skip: !isolated }, async () => {
  const first = dose(alprazolam, "2026-11-02T08:00");
  const second = dose(alprazolam, "2026-11-02T20:00", { amount: 0.5, reason: "Ansiedade" });
  const late = dose(alprazolam, "2026-11-30T23:30");

  const result = await call(writer(alice), "registrar_doses", { doses: [first, second, late] });
  assert.equal(result.isError, false, result.text);
  assert.equal(result.data!.criadas, 3);
  assert.equal(result.data!.mudancas.doses.incluidas.length, 3);
  assert.equal(result.data!.mudancas.doses.incluidas.find((row: Reply) => row.id === late.requestId).tomadaEm, "2026-11-30T23:30");
  assert.equal((await prisma.medicationDose.findUniqueOrThrow({ where: { id: late.requestId } })).takenAt.toISOString(), "2026-12-01T02:30:00.000Z");
  assert.equal((await prisma.medicationDose.findUniqueOrThrow({ where: { id: first.requestId } })).amount.toFixed(3), "0.250", "sem amount, a padrão");

  const again = await call(writer(alice), "registrar_doses", { doses: [first, second] });
  assert.equal(again.data!.criadas, 0);
  assert.equal(again.data!.repetidas, 2);

  const before = await prisma.medicationDose.count({ where: { userId: alice } });
  const future = await call(writer(alice), "registrar_doses", { doses: [dose(alprazolam, "2026-11-03T09:00"), dose(alprazolam, "2099-01-01T10:00")] });
  assert.equal(future.isError, true);
  assert.match(future.text, /futuro/);
  assert.equal(await prisma.medicationDose.count({ where: { userId: alice } }), before, "nada do lote foi gravado");

  const bad = await call(writer(alice), "registrar_doses", { doses: [dose(alprazolam, "2026-13-01T10:00")] });
  assert.equal(bad.isError, true);

  // Um UUID em maiúsculas (o `uuidgen` do Mac) é o mesmo pedido: não duplica nem dá erro.
  const upper = { ...dose(alprazolam.toUpperCase(), "2026-11-06T10:00"), requestId: randomUUID().toUpperCase() };
  assert.equal((await call(writer(alice), "registrar_doses", { doses: [upper] })).data!.criadas, 1);
  const retried = await call(writer(alice), "registrar_doses", { doses: [upper] });
  assert.equal(retried.isError, false, retried.text);
  assert.equal(retried.data!.repetidas, 1);
  assert.equal((await call(writer(alice), "apagar_doses", { ids: [upper.requestId] })).data!.confirmacao_necessaria, true);
  await prisma.medicationDose.delete({ where: { id: upper.requestId.toLowerCase() } });
});

test("o resumo conta por mês e por dia no relógio de São Paulo", { skip: !isolated }, async () => {
  const month = await call(reader(alice), "resumo_remedios", { de: "2026-11" });
  assert.equal(month.isError, false, month.text);
  const summary = month.data!.remedios.find((entry: Reply) => entry.id === alprazolam);
  assert.equal(summary.doses, 3);
  assert.equal(summary.total, "1.000");
  assert.equal(summary.diasComDose, 2);
  assert.deepEqual(summary.periodos, [{ periodo: "2026-11", doses: 3, total: "1.000" }]);

  const byDay = await call(reader(alice), "resumo_remedios", { medicationId: alprazolam, de: "2026-11", ate: "2026-12", agrupar: "dia" });
  assert.deepEqual(byDay.data!.remedios[0].periodos, [
    { periodo: "2026-11-02", doses: 2, total: "0.750" },
    { periodo: "2026-11-30", doses: 1, total: "0.250" },
  ]);
  assert.equal(byDay.data!.remedios[0].ultimaDoseNoPeriodo, "2026-11-30T23:30");

  assert.equal((await call(reader(alice), "resumo_remedios", { de: "2026-12", ate: "2026-11" })).isError, true);
});

test("corrigir só o que mudou, e o motivo se mantém quando não vem", { skip: !isolated }, async () => {
  const target = await prisma.medicationDose.findFirstOrThrow({ where: { userId: alice, reason: "Ansiedade" } });

  const corrected = await call(writer(alice), "corrigir_dose", { id: target.id, amount: 0.25 });
  assert.equal(corrected.isError, false, corrected.text);
  const row = await prisma.medicationDose.findUniqueOrThrow({ where: { id: target.id } });
  assert.equal(row.amount.toFixed(3), "0.250");
  assert.equal(row.reason, "Ansiedade");
  assert.equal(row.takenAt.toISOString(), target.takenAt.toISOString());

  await call(writer(alice), "corrigir_dose", { id: target.id, reason: "" });
  assert.equal((await prisma.medicationDose.findUniqueOrThrow({ where: { id: target.id } })).reason, null);
  await call(writer(alice), "corrigir_dose", { id: target.id, reason: "Ansiedade", takenAt: "2026-11-02T21:00" });
  assert.equal((await prisma.medicationDose.findUniqueOrThrow({ where: { id: target.id } })).takenAt.toISOString(), "2026-11-03T00:00:00.000Z");
});

test("apagar doses e excluir remédio pedem as duas etapas, e remédio com doses só se arquiva", { skip: !isolated }, async () => {
  const ids = (await prisma.medicationDose.findMany({ where: { userId: alice }, take: 2, orderBy: { takenAt: "asc" } })).map((row) => row.id);

  const preview = await call(writer(alice), "apagar_doses", { ids });
  assert.equal(preview.data!.confirmacao_necessaria, true);
  assert.equal(preview.data!.resumo.quantidade, 2);
  assert.equal(await prisma.medicationDose.count({ where: { id: { in: ids } } }), 2, "a primeira etapa não grava");

  const removed = await call(writer(alice), "apagar_doses", { ids, confirmacao: preview.data!.codigo_de_confirmacao });
  assert.equal(removed.isError, false, removed.text);
  assert.equal(removed.data!.mudancas.doses.removidas.length, 2);
  assert.equal(await prisma.medicationDose.count({ where: { id: { in: ids } } }), 0);

  const withDoses = await call(writer(alice), "excluir_remedio", { id: alprazolam });
  assert.equal(withDoses.isError, true);
  assert.match(withDoses.text, /arquiva/);

  const archived = await call(writer(alice), "salvar_remedio", { id: alprazolam, archived: true });
  assert.equal(archived.data!.mudancas.remedios.alteradas[0].depois.arquivado, true);
  assert.equal((await call(writer(alice), "registrar_doses", { doses: [dose(alprazolam, "2026-11-04T10:00")] })).isError, true);

  const empty = (await call(writer(alice), "salvar_remedio", { name: "Sem doses", defaultDose: 1, unit: "UNITS" })).data!.id;
  const step = await call(writer(alice), "excluir_remedio", { id: empty });
  assert.equal(step.data!.confirmacao_necessaria, true);
  const done = await call(writer(alice), "excluir_remedio", { id: empty, confirmacao: step.data!.codigo_de_confirmacao });
  assert.equal(done.data!.mudancas.remedios.removidas.length, 1);
});

test("sem a área ligada nenhuma ferramenta de Saúde lê ou grava, nem na primeira etapa", { skip: !isolated }, async () => {
  const someDose = await prisma.medicationDose.findFirstOrThrow({ where: { userId: alice } });
  const attempts: [string, unknown][] = [
    ["resumo_remedios", { de: "2026-11" }],
    ["salvar_remedio", { name: "X", defaultDose: 1, unit: "MG" }],
    ["excluir_remedio", { id: alprazolam }],
    ["registrar_doses", { doses: [dose(alprazolam, "2026-11-01T10:00")] }],
    ["corrigir_dose", { id: someDose.id, amount: 1 }],
    ["apagar_doses", { ids: [someDose.id] }],
  ];

  for (const [name, args] of attempts) {
    const result = await call(writer(carol), name, args);
    assert.equal(result.isError, true, name);
    assert.match(result.text, /Área não disponível|não está ligada/, name);
  }

  assert.equal(await prisma.medication.count({ where: { userId: carol } }), 0);
});

test("um usuário não alcança o remédio nem a dose de outro", { skip: !isolated }, async () => {
  const target = await prisma.medicationDose.findFirstOrThrow({ where: { userId: alice } });
  const before = await prisma.medicationDose.count({ where: { userId: alice } });

  for (const [name, args] of [
    ["registrar_doses", { doses: [dose(alprazolam, "2026-11-05T10:00")] }],
    ["salvar_remedio", { id: alprazolam, name: "Roubado" }],
    ["corrigir_dose", { id: target.id, amount: 1 }],
    ["apagar_doses", { ids: [target.id] }],
    ["excluir_remedio", { id: alprazolam }],
    ["resumo_remedios", { medicationId: alprazolam, de: "2026-11" }],
  ] as [string, unknown][]) {
    assert.equal((await call(writer(bob), name, args)).isError, true, name);
  }

  assert.equal(await prisma.medicationDose.count({ where: { userId: alice } }), before);
  assert.equal((await prisma.medication.findUniqueOrThrow({ where: { id: alprazolam } })).name, "Alprazolam");
  assert.deepEqual((await call(reader(bob), "resumo_remedios", { de: "2026-11" })).data!.remedios, []);
});

test("as tabelas da Saúde aparecem para consulta só com a área ligada", { skip: !isolated }, async () => {
  const listing = (await call(reader(alice), "listar_tabelas", {})).data!;
  const tables = listing.tabelas.map((table: Reply) => table.tabela);

  assert.ok(tables.includes("medications") && tables.includes("medication_doses"));
  assert.ok(listing.areas.some((area: Reply) => area.id === "saude"));
  const query = await call(reader(alice), "consultar_tabela", { tabela: "medications" });
  assert.equal(query.isError, false, query.text);
  assert.ok(!query.text.includes("normalizedName"), "coluna interna não sai");

  const none = (await call(reader(carol), "listar_tabelas", {})).data!;
  assert.ok(!none.tabelas.some((table: Reply) => table.tabela === "medications"));
  assert.equal((await call(reader(carol), "consultar_tabela", { tabela: "medications" })).isError, true);
});
