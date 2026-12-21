import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import {
  addPosition,
  cloneLatestMonth,
  editPosition,
  MonthEditError,
  removePosition,
  setMonthOpen,
  undoChange,
  updateMonthQuotes,
} from "@/modules/portfolio/application/month-editing";
import { NO_REDEMPTION } from "@/modules/portfolio/domain/redemption";
import { addMonths, currentReferenceMonth } from "@/modules/quotes/domain/calendar";

// Spec 142, F4: caracterização da edição da carteira pela tela (com o desfazer ligado), antes e depois de virar casos
// de uso. Incluir, editar, remover, cotação à mão, desfazer, abrir e fechar o mês e clonar. Só roda no schema
// descartável `teste`; em public é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const owners: string[] = [];
const symbols: string[] = [];
const current = currentReferenceMonth();
const previous = addMonths(current, -1);
const cash = [{ assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weightPercent: "100" }];
const stocks = [{ assetClass: "Renda Variável", subclass: "Ações EUA", duration: NO_REDEMPTION, weightPercent: "100" }];

async function seedUser(tag: string) {
  const userId = randomUUID();
  owners.push(userId);
  await prisma.user.create({ data: { id: userId, name: tag, email: `${userId}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId, name: `Banco ${tag} ${userId.slice(0, 4)}`, normalizedName: `banco ${tag} ${userId.slice(0, 4)}` } });
  const account = await prisma.account.create({ data: { userId, institutionId: institution.id, name: "Conta" } });
  return { userId, accountId: account.id };
}

async function seedEtf(userId: string) {
  const symbol = `F4-${userId.slice(0, 8).toUpperCase()}`;
  symbols.push(symbol);
  const asset = await prisma.asset.create({
    data: { userId, normalizedKey: `etf-${userId}`, name: `ETF ${symbol}`, ticker: symbol, quoteSymbol: symbol, baseCurrency: "USD", assetType: "us-etf" },
  });
  // Repetida do mês anterior: a cotação pode ser digitada à mão (spec 028).
  await prisma.marketQuote.create({
    data: { referenceDate: current, symbol, instrumentType: "ETF", baseCurrency: "USD", valueBrl: 100, quoteDate: previous, carriedFrom: previous },
  });
  return { symbol, assetId: asset.id };
}

after(async () => {
  if (!isolated) return;
  const where = { userId: { in: owners } };
  await prisma.position.deleteMany({ where });
  await prisma.asset.deleteMany({ where });
  await prisma.account.deleteMany({ where });
  await prisma.institution.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: owners } } });
  await prisma.marketQuote.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.$disconnect();
});

const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

test("incluir, editar, cotação à mão e desfazer, remover e desfazer", { skip: !isolated }, async () => {
  const { userId, accountId } = await seedUser("edicao");
  const { symbol, assetId } = await seedEtf(userId);
  const month = await prisma.portfolioMonth.create({ data: { userId, referenceDate: current, status: "DRAFT" } });

  // Caixa novo: o valor é o saldo, com o saldo inicial como movimento.
  const addedCash = await as(userId, () =>
    addPosition({
      monthId: month.id,
      addition: {
        accountId,
        newAsset: { name: "Caixa F4", kind: "brl-cash", ticker: null, maturityDate: null, quoteCheckToken: null, manualPriceBrl: null },
        value: "1000",
        strategy: "Reserva",
        allocations: cash,
      },
    }),
  );
  assert.ok(addedCash.undoToken, "a inclusão pela tela guarda o desfazer");
  const cashPosition = await prisma.position.findFirstOrThrow({ where: { portfolioMonthId: month.id, asset: { name: "Caixa F4" } }, include: { transactions: true, allocations: true } });
  assert.deepEqual([cashPosition.quantity.toString(), cashPosition.totalBrl.toString(), cashPosition.strategy], ["1000", "1000", "Reserva"]);
  assert.deepEqual(cashPosition.transactions.map((entry) => [entry.kind, entry.amountBrl.toString()]), [["OPENING", "1000"]]);
  assert.deepEqual(cashPosition.allocations.map((entry) => [entry.assetClass, entry.weight.toString()]), [["Caixa", "1"]]);

  // ETF existente: quantidade × cotação do mês.
  await as(userId, () => addPosition({ monthId: month.id, addition: { accountId, assetId, value: "2", strategy: null, allocations: stocks } }));
  const etf = await prisma.position.findFirstOrThrow({ where: { portfolioMonthId: month.id, assetId } });
  assert.deepEqual([etf.quantity.toString(), etf.unitPriceBrl?.toString(), etf.totalBrl.toString()], ["2", "100", "200"]);

  await assert.rejects(
    as(userId, () => addPosition({ monthId: month.id, addition: { accountId, assetId, value: "1", strategy: null, allocations: stocks } })),
    (error: unknown) => error instanceof MonthEditError && /já possui posição/.test(error.message),
  );
  await assert.rejects(
    as(userId, () => addPosition({ monthId: month.id, addition: { accountId, assetId, value: "1", strategy: null, allocations: [{ ...stocks[0], weightPercent: "90" }] } })),
    (error: unknown) => error instanceof MonthEditError && /somam 90\.00%/.test(error.message),
  );

  // Editar: estratégia e nome do ativo; o desfazer volta o ativo também.
  const edited = await as(userId, () =>
    editPosition({ monthId: month.id, edit: { positionId: cashPosition.id, strategy: "Emergência", allocations: cash, asset: { name: "Caixa F4 renomeado", liquidity: "D+0", maturityDate: null } } }),
  );
  assert.equal((await prisma.position.findUniqueOrThrow({ where: { id: cashPosition.id } })).strategy, "Emergência");
  assert.equal((await prisma.asset.findUniqueOrThrow({ where: { id: cashPosition.assetId } })).name, "Caixa F4 renomeado");
  await as(userId, () => undoChange(edited.undoToken!));
  assert.equal((await prisma.position.findUniqueOrThrow({ where: { id: cashPosition.id } })).strategy, "Reserva");
  assert.equal((await prisma.asset.findUniqueOrThrow({ where: { id: cashPosition.assetId } })).name, "Caixa F4");

  // Cotação à mão: reprecifica e guarda a digitada; o desfazer volta tudo.
  const quoted = await as(userId, () => updateMonthQuotes({ monthId: month.id, quotes: [{ symbol, valueBrl: "150" }] }));
  assert.equal((await prisma.position.findUniqueOrThrow({ where: { id: etf.id } })).totalBrl.toString(), "300");
  assert.equal(await prisma.manualQuote.count({ where: { userId, symbol } }), 1);
  await as(userId, () => undoChange(quoted.undoToken!));
  assert.equal((await prisma.position.findUniqueOrThrow({ where: { id: etf.id } })).totalBrl.toString(), "200");
  assert.equal(await prisma.manualQuote.count({ where: { userId, symbol } }), 0);
  await assert.rejects(as(userId, () => undoChange(quoted.undoToken!)), (error: unknown) => error instanceof MonthEditError);

  // Remover e desfazer: a posição volta com o movimento.
  const removed = await as(userId, () => removePosition({ monthId: month.id, positionId: etf.id }));
  assert.equal(await prisma.position.count({ where: { id: etf.id } }), 0);
  await as(userId, () => undoChange(removed.undoToken!));
  const restored = await prisma.position.findUniqueOrThrow({ where: { id: etf.id }, include: { transactions: true, allocations: true } });
  assert.deepEqual([restored.totalBrl.toString(), restored.transactions.length, restored.allocations.length], ["200", 1, 1]);

  // Fechar trava a edição; fechar de novo e abrir de novo avisam.
  await as(userId, () => setMonthOpen({ monthId: month.id, open: false }));
  assert.ok((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: month.id } })).closedAt);
  await assert.rejects(as(userId, () => setMonthOpen({ monthId: month.id, open: false })), /já está fechado/);
  await assert.rejects(
    as(userId, () => removePosition({ monthId: month.id, positionId: etf.id })),
    (error: unknown) => error instanceof MonthEditError && /está fechado/.test(error.message),
  );
  await as(userId, () => setMonthOpen({ monthId: month.id, open: true }));
  await assert.rejects(as(userId, () => setMonthOpen({ monthId: month.id, open: true })), /já está aberto/);

  // Outro usuário não alcança a competência.
  const stranger = await seedUser("estranho");
  await assert.rejects(as(stranger.userId, () => removePosition({ monthId: month.id, positionId: etf.id })), /não existe/);
});

test("clonar a competência mais recente e desfazer", { skip: !isolated }, async () => {
  const { userId, accountId } = await seedUser("clone");
  const { assetId } = await seedEtf(userId);
  const source = await prisma.portfolioMonth.create({ data: { userId, referenceDate: previous, status: "REVIEWED", closedAt: new Date() } });
  const position = await prisma.position.create({
    data: { userId, portfolioMonthId: source.id, accountId, assetId, quantity: 3, openingQuantity: 3, unitPriceBrl: 90, totalBrl: 270, strategy: "Longo prazo" },
  });
  await prisma.positionAllocation.create({ data: { userId, positionId: position.id, assetClass: "Renda Variável", subclass: "Ações EUA", duration: NO_REDEMPTION, weight: 1 } });

  const cloned = await as(userId, () => cloneLatestMonth());
  assert.equal(cloned.referenceDate.getTime(), current.getTime());
  const copy = await prisma.position.findFirstOrThrow({ where: { portfolioMonthId: cloned.monthId }, include: { allocations: true } });
  assert.deepEqual([copy.quantity.toString(), copy.openingQuantity.toString(), copy.totalBrl.toString(), copy.strategy, copy.allocations.length], ["3", "3", "270", "Longo prazo", 1]);
  assert.equal((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: cloned.monthId } })).status, "DRAFT");

  await assert.rejects(as(userId, () => cloneLatestMonth()), /já é a do mês corrente/);

  await as(userId, () => undoChange(cloned.undoToken!));
  assert.equal(await prisma.portfolioMonth.count({ where: { id: cloned.monthId } }), 0);
});
