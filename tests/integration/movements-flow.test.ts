import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { MonthEditError, undoChange } from "@/modules/portfolio/application/month-editing";
import { addTransaction, liquidatePosition, removeTransaction, updateTransaction } from "@/modules/portfolio/application/position-transactions";
import { ensureDefaultTargetPlan, saveTargetPlan, TargetPlanError } from "@/modules/portfolio/application/target-plan-editing";
import { NO_REDEMPTION } from "@/modules/portfolio/domain/redemption";
import { addMonths, calendarDay, currentReferenceMonth, toDateKey } from "@/modules/quotes/domain/calendar";

// Spec 142, F4b: caracterização das movimentações, da liquidação e das metas pela tela (com o desfazer), antes e
// depois de virarem casos de uso. Só roda no schema descartável `teste`; em public é ignorado.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const owners: string[] = [];
const symbols: string[] = [];
const current = currentReferenceMonth();
const today = toDateKey(calendarDay(new Date()));
const firstDay = toDateKey(current);

async function seed(tag: string) {
  const userId = randomUUID();
  owners.push(userId);
  await prisma.user.create({ data: { id: userId, name: tag, email: `${userId}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId, name: `Banco ${tag} ${userId.slice(0, 4)}`, normalizedName: `banco ${tag} ${userId.slice(0, 4)}` } });
  const account = await prisma.account.create({ data: { userId, institutionId: institution.id, name: "Conta" } });
  const month = await prisma.portfolioMonth.create({ data: { userId, referenceDate: current, status: "DRAFT" } });
  const cashAsset = await prisma.asset.create({ data: { userId, normalizedKey: `caixa-${userId}`, name: "Caixa", baseCurrency: "BRL", assetType: "brl-cash" } });
  const cash = await prisma.position.create({
    data: { userId, portfolioMonthId: month.id, accountId: account.id, assetId: cashAsset.id, quantity: 1000, openingQuantity: 1000, totalBrl: 1000 },
  });
  await prisma.positionAllocation.create({ data: { userId, positionId: cash.id, assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weight: 1 } });
  const symbol = `F4B-${userId.slice(0, 8).toUpperCase()}`;
  symbols.push(symbol);
  const etfAsset = await prisma.asset.create({
    data: { userId, normalizedKey: `etf-${userId}`, name: "ETF", ticker: symbol, quoteSymbol: symbol, baseCurrency: "BRL", assetType: "br-etf" },
  });
  const etf = await prisma.position.create({
    data: { userId, portfolioMonthId: month.id, accountId: account.id, assetId: etfAsset.id, quantity: 10, openingQuantity: 10, unitPriceBrl: 50, totalBrl: 500 },
  });
  await prisma.positionAllocation.create({ data: { userId, positionId: etf.id, assetClass: "Renda Variável", subclass: "Ações BR", duration: NO_REDEMPTION, weight: 1 } });
  return { userId, monthId: month.id, cashId: cash.id, etfId: etf.id, accountId: account.id };
}

after(async () => {
  if (!isolated) return;
  const where = { userId: { in: owners } };
  await prisma.position.deleteMany({ where });
  await prisma.asset.deleteMany({ where });
  await prisma.account.deleteMany({ where });
  await prisma.institution.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: owners } } });
  await prisma.$disconnect();
});

const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const total = async (id: string) => {
  const position = await prisma.position.findUniqueOrThrow({ where: { id } });
  return [position.quantity.toString(), position.totalBrl.toString()];
};
const movement = (positionId: string, overrides: Partial<Parameters<typeof addTransaction>[0]["transaction"]> = {}) => ({
  positionId,
  kind: "CONTRIBUTION" as const,
  occurredOn: today,
  quantity: null,
  unitPriceBrl: null,
  amountBrl: "200",
  note: null,
  ...overrides,
});

test("aporte, correção, retirada, apagar e desfazer; regras de data e saldo", { skip: !isolated }, async () => {
  const user = await seed("movimentos");

  const added = await as(user.userId, () => addTransaction({ monthId: user.monthId, transaction: movement(user.cashId, { note: "  bônus  " }) }));
  assert.ok(added.undoToken);
  assert.deepEqual(await total(user.cashId), ["1200", "1200"]);
  const entry = await prisma.positionTransaction.findFirstOrThrow({ where: { positionId: user.cashId } });
  assert.deepEqual([entry.kind, entry.amountBrl.toString(), entry.note], ["CONTRIBUTION", "200", "bônus"]);

  // Correção no lugar: vira retirada de 300.
  await as(user.userId, () =>
    updateTransaction({ monthId: user.monthId, transactionId: entry.id, transaction: movement(user.cashId, { kind: "WITHDRAWAL", amountBrl: "300" }) }),
  );
  assert.deepEqual(await total(user.cashId), ["700", "700"]);
  assert.equal(await prisma.positionTransaction.count({ where: { positionId: user.cashId } }), 1);

  // Ativo cotado: quantidade × preço precisam fechar com o valor.
  await as(user.userId, () =>
    addTransaction({ monthId: user.monthId, transaction: movement(user.etfId, { quantity: "2", unitPriceBrl: "55", amountBrl: "110" }) }),
  );
  assert.deepEqual(await total(user.etfId), ["12", "600"]);
  await assert.rejects(
    as(user.userId, () => addTransaction({ monthId: user.monthId, transaction: movement(user.etfId, { quantity: "2", unitPriceBrl: "55", amountBrl: "200" }) })),
    /não fecham/,
  );
  await assert.rejects(
    as(user.userId, () => addTransaction({ monthId: user.monthId, transaction: movement(user.etfId, { amountBrl: "10" }) })),
    /Informe a quantidade movimentada/,
  );

  // Datas e saldo.
  await assert.rejects(
    as(user.userId, () => addTransaction({ monthId: user.monthId, transaction: movement(user.cashId, { occurredOn: toDateKey(addMonths(current, -1)) }) })),
    /dentro da competência/,
  );
  await assert.rejects(
    as(user.userId, () => addTransaction({ monthId: user.monthId, transaction: movement(user.cashId, { kind: "WITHDRAWAL", amountBrl: "5000" }) })),
    (error: unknown) => error instanceof MonthEditError && /maior que a posição/.test(error.message),
  );
  await assert.rejects(
    as(user.userId, () => addTransaction({ monthId: user.monthId, transaction: movement(user.cashId, { amountBrl: "0,001" }) })),
    /até dois centavos/,
  );

  // Apagar e desfazer.
  const removed = await as(user.userId, () => removeTransaction({ monthId: user.monthId, transactionId: entry.id }));
  assert.deepEqual(await total(user.cashId), ["1000", "1000"]);
  await as(user.userId, () => undoChange(removed.undoToken!));
  assert.deepEqual(await total(user.cashId), ["700", "700"]);
  assert.equal(firstDay <= today, true);
});

test("liquidação: diferença como rendimento no saldo em reais, preço executado no cotado", { skip: !isolated }, async () => {
  const user = await seed("liquidacao");

  // Recebeu 990 de um saldo de 1000: acerto negativo antes da retirada total.
  await as(user.userId, () => liquidatePosition({ monthId: user.monthId, liquidation: { positionId: user.cashId, occurredOn: today, amountBrl: "990" } }));
  assert.deepEqual(await total(user.cashId), ["0", "0"]);
  const legs = await prisma.positionTransaction.findMany({ where: { positionId: user.cashId }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(
    legs.map((leg) => [leg.kind, leg.amountBrl.toString(), leg.note]),
    [["INCOME", "-10", "Liquidação: recebido abaixo do saldo"], ["WITHDRAWAL", "990", "Liquidação"]],
  );
  await assert.rejects(
    as(user.userId, () => liquidatePosition({ monthId: user.monthId, liquidation: { positionId: user.cashId, occurredOn: today, amountBrl: "1" } })),
    /já está liquidada/,
  );

  const liquidated = await as(user.userId, () => liquidatePosition({ monthId: user.monthId, liquidation: { positionId: user.etfId, occurredOn: today, amountBrl: "520" } }));
  assert.deepEqual(await total(user.etfId), ["0", "0"]);
  const sale = await prisma.positionTransaction.findFirstOrThrow({ where: { positionId: user.etfId } });
  assert.deepEqual([sale.kind, sale.quantity.toString(), sale.unitPriceBrl?.toString(), sale.amountBrl.toString()], ["WITHDRAWAL", "10", "52", "520"]);

  await as(user.userId, () => undoChange(liquidated.undoToken!));
  assert.deepEqual(await total(user.etfId), ["10", "500"]);

  // Liquidar antes de um mês que ainda tem a posição é recusado.
  const next = await prisma.portfolioMonth.create({ data: { userId: user.userId, referenceDate: addMonths(current, 1), status: "DRAFT" } });
  await prisma.position.create({ data: { userId: user.userId, portfolioMonthId: next.id, accountId: user.accountId, assetId: (await prisma.position.findUniqueOrThrow({ where: { id: user.etfId } })).assetId, quantity: 10, openingQuantity: 10, unitPriceBrl: 50, totalBrl: 500 } });
  await assert.rejects(
    as(user.userId, () => liquidatePosition({ monthId: user.monthId, liquidation: { positionId: user.etfId, occurredOn: today, amountBrl: "1" } })),
    /continua nos meses seguintes/,
  );
});

test("metas: padrão criado uma vez; salvar confere as somas e o que mudou", { skip: !isolated }, async () => {
  const user = await seed("metas");

  assert.equal(await as(user.userId, () => ensureDefaultTargetPlan()), "created");
  assert.equal(await as(user.userId, () => ensureDefaultTargetPlan()), "existing");
  const plan = await prisma.targetPlan.findFirstOrThrow({ where: { userId: user.userId }, include: { targets: true } });
  const targets = plan.targets.map((target) => ({ key: target.key, percent: target.percentage.mul(100).toString() }));

  await assert.rejects(as(user.userId, () => saveTargetPlan({ targets, tolerance: plan.tolerancePercent.toString() })), (error: unknown) => error instanceof TargetPlanError && /Nada mudou/.test(error.message));
  await assert.rejects(as(user.userId, () => saveTargetPlan({ targets: targets.slice(1), tolerance: "3" })), /não correspondem/);
  await assert.rejects(as(user.userId, () => saveTargetPlan({ targets, tolerance: "99" })), /tolerância entre 0/);

  const saved = await as(user.userId, () => saveTargetPlan({ targets, tolerance: "2,5", periodStart: firstDay.slice(0, 7) }));
  assert.equal(saved.id, plan.id);
  const after = await prisma.targetPlan.findUniqueOrThrow({ where: { id: plan.id } });
  assert.deepEqual([after.tolerancePercent.toString(), after.periodStart?.toISOString().slice(0, 10)], ["2.5", firstDay]);
});
