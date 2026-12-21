import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { handleRpcBody } from "@/modules/mcp/application/server";
import type { McpPrincipal } from "@/modules/mcp/application/oauth";
import { getMonthContext } from "@/modules/portfolio/application/get-month-context";
import { getPortfolioMonths } from "@/modules/portfolio/application/get-portfolio-months";
import { getPositionHistory } from "@/modules/portfolio/application/get-position-history";
import { undoChange } from "@/modules/portfolio/application/month-editing";
import { addTransaction } from "@/modules/portfolio/application/position-transactions";

// Spec 117, no banco: a trava por competência, o lote do MCP em ordem, o desfazer gravado no banco, os CHECK,
// o `diferente` com nulo e o contrato do MCP. Só roda no schema descartável `teste`
// (pnpm db:test-schema create teste); em public é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const alice = randomUUID();
const bob = randomUUID();
let monthId = "";
let emptyMonthId = "";
let accountId = "";
let positionId = "";
let assetId = "";

const principal = (userId: string): McpPrincipal => ({
  connectionId: randomUUID(),
  userId,
  clientId: randomUUID(),
  clientName: "teste",
  scope: "leitura escrita",
});

/** A resposta de uma ferramenta, já em JSON: o formato varia por ferramenta, então o teste a lê por caminho. */
type Reply = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function toolCall(id: number, name: string, args: unknown) {
  return { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } };
}

function parse(response: { result?: unknown }) {
  const result = response.result as { content: { text: string }[]; isError?: boolean };
  return { isError: result.isError === true, text: result.content[0].text, data: result.isError ? null : (JSON.parse(result.content[0].text) as Reply) };
}

async function call(userId: string, name: string, args: unknown) {
  const outcome = await handleRpcBody(toolCall(1, name, args), principal(userId));
  assert.equal(outcome.status, 200);
  return parse((outcome as { body: { result?: unknown } }).body);
}

const contribution = (amount: string, day = "2026-11-05") => ({
  monthId,
  transaction: { positionId, kind: "CONTRIBUTION" as const, occurredOn: day, quantity: null, unitPriceBrl: null, amountBrl: amount, note: null },
});

const totalOf = async () => (await prisma.position.findUniqueOrThrow({ where: { id: positionId } })).totalBrl.toString();

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({
    data: [
      { id: alice, name: "Alice", email: `${alice}@example.test` },
      { id: bob, name: "Bob", email: `${bob}@example.test` },
    ],
  });
  // Investimentos é uma área ligada pelo usuário (spec 121): as duas contas a ligaram.
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "INVESTMENTS" },
      { userId: bob, module: "INVESTMENTS" },
    ],
  });
  const institution = await prisma.institution.create({ data: { userId: alice, name: "Banco 117", normalizedName: "banco 117" } });
  accountId = (await prisma.account.create({ data: { userId: alice, institutionId: institution.id, name: "Conta 117" } })).id;
  monthId = (await prisma.portfolioMonth.create({ data: { userId: alice, referenceDate: new Date("2026-11-01"), status: "DRAFT" } })).id;
  emptyMonthId = (await prisma.portfolioMonth.create({ data: { userId: alice, referenceDate: new Date("2026-09-01"), status: "REVIEWED" } })).id;
  await prisma.portfolioMonth.create({ data: { userId: bob, referenceDate: new Date("2026-11-01"), status: "DRAFT" } });

  const added = await call(alice, "incluir_posicao", {
    monthId,
    addition: {
      accountId,
      newAsset: { name: "Caixa 117", kind: "brl-cash", ticker: null, maturityDate: null, quoteCheckToken: null, manualPriceBrl: null },
      value: "1000",
      strategy: null,
      allocations: [{ assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weightPercent: "100" }],
    },
  });
  assert.equal(added.isError, false, added.text);
  positionId = added.data!.mudancas.posicoes.incluidas[0].id as string;
  assetId = (await prisma.position.findUniqueOrThrow({ where: { id: positionId } })).assetId;
});

after(async () => {
  if (!isolated) return;
  // Contas e instituições não caem em cascata com o usuário (chave estrangeira sem ação): saem antes.
  const owners = { userId: { in: [alice, bob] } };
  await prisma.position.deleteMany({ where: owners });
  await prisma.account.deleteMany({ where: owners });
  await prisma.institution.deleteMany({ where: owners });
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob] } } });
  await prisma.$disconnect();
});

// --- Trava por competência -----------------------------------------------------------

test("gravações simultâneas na mesma posição não se perdem: o saldo soma todas", { skip: !isolated }, async () => {
  const before = await totalOf();
  assert.equal(before, "1000");

  const replies = await Promise.all(Array.from({ length: 8 }, () => call(alice, "registrar_movimentacao", contribution("10.00"))));

  assert.ok(replies.every((reply) => !reply.isError), replies.map((reply) => reply.text).join(" | "));
  const stored = await prisma.position.findUniqueOrThrow({ where: { id: positionId } });
  assert.equal(stored.totalBrl.toString(), "1080", "oito aportes de 10 sobre 1000");
  assert.equal(stored.quantity.toString(), "1080");
  assert.equal(await prisma.positionTransaction.count({ where: { positionId, kind: "CONTRIBUTION" } }), 8);
});

test("lote do MCP: os itens rodam na ordem, um depois do outro", { skip: !isolated }, async () => {
  const outcome = await handleRpcBody(
    [toolCall(11, "registrar_movimentacao", contribution("5.00")), toolCall(12, "registrar_movimentacao", contribution("5.00")), toolCall(13, "registrar_movimentacao", contribution("5.00"))],
    principal(alice),
  );

  assert.equal(outcome.status, 200);
  const responses = (outcome as { body: { id: number; result?: unknown }[] }).body;
  assert.deepEqual(responses.map((response) => response.id), [11, 12, 13]);
  assert.ok(responses.every((response) => !parse(response).isError));
  // Cada resposta enxerga o saldo que a anterior deixou: o antes de uma é o depois da outra.
  const totals = responses.map((response) => {
    const change = parse(response).data!.mudancas.posicoes.alteradas[0];
    return [change.antes.totalBrl, change.depois.totalBrl];
  });
  assert.deepEqual(totals, [["1080", "1085"], ["1085", "1090"], ["1090", "1095"]]);
  assert.equal(await totalOf(), "1095");
});

test("o MCP não guarda desfazer: nenhuma entrada no banco depois de todas as gravações", { skip: !isolated }, async () => {
  assert.equal(await prisma.portfolioUndoEntry.count({ where: { userId: alice } }), 0);
});

// --- Desfazer no banco -----------------------------------------------------------------

test("desfazer: a entrada fica no banco, vale uma vez e só para o dono", { skip: !isolated }, async () => {
  const before = await totalOf();
  const result = await runAsUser(alice, () => addTransaction(contribution("50.00", "2026-11-06")));

  assert.ok(result.undoToken, "pela tela há desfazer");
  const rows = await prisma.portfolioUndoEntry.findMany({ where: { userId: alice } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, result.undoToken);
  const minutes = (rows[0].expiresAt.getTime() - Date.now()) / 60_000;
  assert.ok(minutes > 9 && minutes <= 10, `dez minutos, não ${minutes}`);
  assert.equal(await totalOf(), String(Number(before) + 50));

  // Outro usuário não alcança a entrada, e a tentativa não a consome.
  await assert.rejects(() => runAsUser(bob, () => undoChange(result.undoToken!)), /Não é mais possível desfazer/);
  assert.equal(await prisma.portfolioUndoEntry.count({ where: { userId: alice } }), 1);
  // Código que não é de entrada nenhuma.
  await assert.rejects(() => runAsUser(alice, () => undoChange("nao-e-um-codigo")), /Não é mais possível desfazer/);

  const undone = await runAsUser(alice, () => undoChange(result.undoToken!));
  assert.equal(undone.deleted, false);
  assert.equal(await totalOf(), before, "o saldo volta ao de antes, com os mesmos tipos");
  assert.equal(await prisma.portfolioUndoEntry.count({ where: { userId: alice } }), 0, "consumida");
  await assert.rejects(() => runAsUser(alice, () => undoChange(result.undoToken!)), /Não é mais possível desfazer/);
});

test("desfazer: duas chamadas ao mesmo tempo restauram uma vez só", { skip: !isolated }, async () => {
  const before = await totalOf();
  const result = await runAsUser(alice, () => addTransaction(contribution("20.00", "2026-11-07")));
  const attempts = await Promise.allSettled([
    runAsUser(alice, () => undoChange(result.undoToken!)),
    runAsUser(alice, () => undoChange(result.undoToken!)),
  ]);

  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
  assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);
  assert.equal(await totalOf(), before);
});

test("desfazer: entrada vencida não vale e some na próxima gravação; mudança posterior recusa sem gastar a entrada", { skip: !isolated }, async () => {
  const first = await runAsUser(alice, () => addTransaction(contribution("1.00", "2026-11-08")));
  await prisma.portfolioUndoEntry.updateMany({ where: { id: first.undoToken }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(() => runAsUser(alice, () => undoChange(first.undoToken!)), /Não é mais possível desfazer/);

  // A próxima gravação do usuário varre as vencidas.
  const second = await runAsUser(alice, () => addTransaction(contribution("2.00", "2026-11-09")));
  assert.deepEqual((await prisma.portfolioUndoEntry.findMany({ where: { userId: alice } })).map((row) => row.id), [second.undoToken]);

  // Depois de outra alteração, desfazer a primeira sobrescreveria a segunda: recusa, e a entrada continua.
  const third = await runAsUser(alice, () => addTransaction(contribution("3.00", "2026-11-10")));
  await assert.rejects(() => runAsUser(alice, () => undoChange(second.undoToken!)), /A competência mudou depois desta alteração/);
  assert.equal(await prisma.portfolioUndoEntry.count({ where: { id: second.undoToken } }), 1, "a transação desfeita não consome a entrada");
  await runAsUser(alice, () => undoChange(third.undoToken!));
  await runAsUser(alice, () => undoChange(second.undoToken!));
});

// --- CHECK nas tabelas de Investimentos ------------------------------------------------

const violates = (constraint: string) => (error: unknown) => {
  assert.match(String(error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : error), new RegExp(constraint));
  return true;
};

test("o banco recusa o que as regras da carteira proíbem", { skip: !isolated }, async () => {
  const freshAsset = async (name: string) =>
    (await prisma.asset.create({ data: { userId: alice, normalizedKey: `${name}-${randomUUID()}`, name, baseCurrency: "BRL" } })).id;
  const base = { userId: alice, portfolioMonthId: monthId, accountId, quantity: 1, totalBrl: 1 };

  await assert.rejects(prisma.position.create({ data: { ...base, assetId: await freshAsset("neg-qty"), quantity: -1 } }), violates("positions_amounts_not_negative"));
  await assert.rejects(prisma.position.create({ data: { ...base, assetId: await freshAsset("neg-total"), totalBrl: -1 } }), violates("positions_amounts_not_negative"));
  await assert.rejects(prisma.position.create({ data: { ...base, assetId: await freshAsset("neg-open"), openingQuantity: -1 } }), violates("positions_amounts_not_negative"));

  const tx = { userId: alice, positionId, occurredOn: new Date("2026-11-05"), quantity: 1 };
  await assert.rejects(prisma.positionTransaction.create({ data: { ...tx, kind: "CONTRIBUTION", amountBrl: 0 } }), violates("position_transactions_amount_sign"));
  await assert.rejects(prisma.positionTransaction.create({ data: { ...tx, kind: "WITHDRAWAL", amountBrl: -5 } }), violates("position_transactions_amount_sign"));
  await assert.rejects(prisma.positionTransaction.create({ data: { ...tx, kind: "OPENING", amountBrl: 0 } }), violates("position_transactions_amount_sign"));
  await assert.rejects(prisma.positionTransaction.create({ data: { ...tx, kind: "CONTRIBUTION", amountBrl: 1, quantity: -1 } }), violates("position_transactions_quantity_not_negative"));
  await assert.rejects(prisma.positionTransaction.create({ data: { ...tx, kind: "CONTRIBUTION", amountBrl: 1, amountUsd: 0 } }), violates("position_transactions_usd_positive"));
  await assert.rejects(prisma.positionTransaction.create({ data: { ...tx, kind: "CONTRIBUTION", amountBrl: 1, exchangeRateBrl: -1 } }), violates("position_transactions_usd_positive"));
  // O rendimento de acerto de uma liquidação pode ser negativo (spec 059).
  const settled = await prisma.positionTransaction.create({ data: { ...tx, kind: "INCOME", amountBrl: -1.5 } });
  await prisma.positionTransaction.delete({ where: { id: settled.id } });

  await assert.rejects(
    prisma.portfolioMonth.create({ data: { userId: alice, referenceDate: new Date("2026-12-15"), status: "DRAFT" } }),
    violates("portfolio_months_first_day"),
  );

  await assert.rejects(
    prisma.positionAllocation.create({ data: { userId: alice, positionId, assetClass: "Caixa", subclass: "Pós-fixado", duration: "Longo", weight: 1.5 } }),
    violates("position_allocations_weight_range"),
  );
  await assert.rejects(
    prisma.positionAllocation.create({ data: { userId: alice, positionId, assetClass: "Caixa", subclass: "Pós-fixado", duration: "Médio", weight: 0.5, ratePercent: -1 } }),
    violates("position_allocations_rate_not_negative"),
  );

  await assert.rejects(
    prisma.targetPlan.create({ data: { userId: alice, name: "Plano 117 fora da faixa", tolerancePercent: 25 } }),
    violates("target_plans_tolerance_range"),
  );
  const plan = await prisma.targetPlan.create({ data: { userId: alice, name: "Plano 117", isActive: false, tolerancePercent: 2 } });
  await assert.rejects(
    prisma.allocationTarget.create({ data: { userId: alice, planId: plan.id, key: "x", scope: "ASSET_CLASS", primaryLabel: "Caixa", percentage: 2 } }),
    violates("allocation_targets_percentage_range"),
  );
  await prisma.targetPlan.delete({ where: { id: plan.id } });
});

// --- `diferente` não esconde linhas sem valor --------------------------------------------

test("MCP: 'diferente' numa coluna anulável traz também as linhas sem valor", { skip: !isolated }, async () => {
  const mk = (name: string, ticker: string | null) =>
    prisma.asset.create({ data: { userId: alice, normalizedKey: `${name}-${randomUUID()}`, name, ticker, baseCurrency: "BRL" } });
  await mk("Dif117 sem ticker", null);
  await mk("Dif117 AAA", "AAA");
  await mk("Dif117 BBB", "BBB");

  const different = await call(alice, "consultar_tabela", {
    tabela: "assets",
    colunas: ["name"],
    filtros: [
      { coluna: "name", operador: "contem", valor: "Dif117" },
      { coluna: "ticker", operador: "diferente", valor: "AAA" },
    ],
    ordem: [{ coluna: "name" }],
  });
  assert.equal(different.isError, false, different.text);
  assert.deepEqual(different.data!.linhas.map((row: { name: string }) => row.name), ["Dif117 BBB", "Dif117 sem ticker"]);

  // Coluna obrigatória: o filtro funciona como sempre.
  const required = await call(alice, "consultar_tabela", {
    tabela: "assets",
    colunas: ["name"],
    filtros: [
      { coluna: "name", operador: "contem", valor: "Dif117" },
      { coluna: "baseCurrency", operador: "diferente", valor: "USD" },
    ],
  });
  assert.equal(required.data!.total, 3);
});

// --- Contrato do MCP e leituras ------------------------------------------------------------

test("visão geral e alocação do MCP: dinheiro em texto, competência inexistente e mês sem posições respondem o que são", { skip: !isolated }, async () => {
  const total = await totalOf();
  const overview = await call(alice, "visao_geral_investimentos", {});
  assert.equal(overview.isError, false, overview.text);
  assert.equal(overview.data!.totalBrl, Number(total).toFixed(2), "texto com duas casas");
  assert.equal(typeof overview.data!.totalBrl, "string");
  assert.equal(typeof overview.data!.history[0].totalBrl, "string");
  assert.equal(typeof overview.data!.positionCount, "number");

  const allocation = await call(alice, "alocacao_vs_metas", { mes: "2026-11" });
  assert.equal(allocation.isError, false, allocation.text);
  assert.equal(typeof allocation.data!.totalBrl, "string");
  assert.equal(allocation.data!.aggregates.assetClass[0].label, "Caixa");
  assert.equal(typeof allocation.data!.aggregates.assetClass[0].value, "string");

  const missing = await call(alice, "visao_geral_investimentos", { mes: "2019-01" });
  assert.match(missing.data!.mensagem, /A competência 2019-01 não existe na carteira\. Competências: 2026-09, 2026-11\./);

  const empty = await call(alice, "visao_geral_investimentos", { mes: "2026-09" });
  assert.equal(empty.data!.mensagem, "A competência 2026-09 não tem posições.");
  assert.equal((await call(alice, "alocacao_vs_metas", { mes: "2026-09" })).data!.mensagem, "A competência 2026-09 não tem posições.");

  // Quem ligou Investimentos e ainda não tem nenhum mês; e quem não a ligou (spec 121) recebe a explicação, não um erro interno.
  const fresh = randomUUID();
  await prisma.user.create({ data: { id: fresh, name: "Sem meses", email: `${fresh}@example.test` } });
  try {
    assert.equal((await call(fresh, "visao_geral_investimentos", {})).isError, true, "sem a área ligada");
    assert.match((await call(fresh, "visao_geral_investimentos", {})).text, /não está ligada/);
    await prisma.moduleGrant.create({ data: { userId: fresh, module: "INVESTMENTS" } });
    const none = await call(fresh, "visao_geral_investimentos", {});
    assert.equal(none.data!.mensagem, "Não há competências na carteira.");
  } finally {
    await prisma.user.delete({ where: { id: fresh } });
  }
  assert.ok(emptyMonthId);
});

test("totais por competência e por classe vêm somados pelo banco, só do próprio usuário", { skip: !isolated }, async () => {
  const total = Number(await totalOf());
  const months = await runAsUser(alice, () => getPortfolioMonths());
  const november = months.find((month) => month.month === "2026-11")!;
  assert.equal(november.totalBrl, total);
  assert.equal(months.find((month) => month.month === "2026-09")!.totalBrl, 0, "mês sem posições soma zero");
  assert.equal(november.changeBrl, total, "a variação é sobre o mês anterior (setembro, zerado)");

  const bobMonths = await runAsUser(bob, () => getPortfolioMonths());
  assert.deepEqual(bobMonths.map((month) => month.totalBrl), [0]);

  const view = await runAsUser(alice, async () => {
    const { months: all, selected } = await getMonthContext("2026-11");
    return getPositionHistory({ accountId, assetId, months: all, selected });
  });
  assert.deepEqual(view?.classTotals, { Caixa: total });
});
