import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { fixedClock } from "@/core/clock";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { exportBackup, restoreBackup } from "@/modules/backup/application/backup";
import { setMonthOpen } from "@/modules/portfolio/application/month-editing";
import { makeAcknowledgeRolloverNotice, makeGetRolloverNotice, makeRollMonths } from "@/modules/portfolio/composition/month-rollover";

// Spec 141 no banco: os adaptadores do Prisma do caso de uso da virada (piloto da spec 142), presos a um usuário, a
// restauração de um backup sem `closedAt` e o fechamento manual. Só roda no schema descartável `teste`
// (pnpm db:test-schema create teste); em public é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
process.env.BETTER_AUTH_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres!!";

const owners: string[] = [];
const symbols: string[] = [];
const DEC_1 = "2026-12-01T03:30:00.000Z";
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function seed(label: string) {
  const userId = randomUUID();
  const symbol = `T141-${userId.slice(0, 8).toUpperCase()}`;
  owners.push(userId);
  symbols.push(symbol);
  await prisma.user.create({ data: { id: userId, name: label, email: `${userId}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId, name: `Banco ${label}`, normalizedName: `banco ${label}` } });
  const account = await prisma.account.create({ data: { userId, institutionId: institution.id, name: "Conta" } });
  const asset = await prisma.asset.create({
    data: { userId, normalizedKey: `etf-${userId}`, name: `ETF ${label}`, ticker: symbol, quoteSymbol: symbol, baseCurrency: "USD" },
  });
  await prisma.quoteSymbol.create({ data: { symbol, instrumentType: "STOCK", baseCurrency: "USD" } });
  const daily = (day: string, value: string) => ({
    symbol,
    quoteDate: date(day),
    instrumentType: "STOCK",
    baseCurrency: "USD",
    valueBrl: value,
    provider: "teste",
    fetchedAt: new Date(),
  });
  await prisma.dailyQuote.createMany({ data: [daily("2026-11-27", "3100"), daily("2026-11-30", "3150"), daily("2026-12-01", "3200")] });
  await prisma.portfolioMonth.create({
    data: { userId, referenceDate: date("2026-10-01"), status: "REVIEWED", closedAt: new Date("2026-11-02T12:00:00Z") },
  });
  const november = await prisma.portfolioMonth.create({ data: { userId, referenceDate: date("2026-11-01"), status: "DRAFT" } });
  await prisma.marketQuote.create({
    data: { referenceDate: date("2026-11-01"), symbol, instrumentType: "STOCK", baseCurrency: "USD", valueBrl: "3000", quoteDate: date("2026-11-20") },
  });
  const position = await prisma.position.create({
    data: {
      userId,
      portfolioMonthId: november.id,
      accountId: account.id,
      assetId: asset.id,
      quantity: 2,
      openingQuantity: 2,
      unitPriceBrl: 3000,
      totalBrl: 6000,
    },
  });
  await prisma.positionAllocation.create({
    data: { userId, positionId: position.id, assetClass: "Renda variável", subclass: "Ações EUA", duration: "Longo", weight: 1 },
  });
  return { userId, symbol, novemberId: november.id };
}

after(async () => {
  if (!isolated) return;
  const where = { userId: { in: owners } };
  await prisma.position.deleteMany({ where });
  await prisma.account.deleteMany({ where });
  await prisma.institution.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: owners } } });
  await prisma.marketQuote.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.dailyQuote.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.quoteSymbol.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.$disconnect();
});

test("o job fecha novembro pelo dia 30, cria dezembro e avisa até o OK", { skip: !isolated }, async () => {
  const user = await seed("virada");
  const dependencies = { prisma, userId: user.userId, clock: fixedClock(DEC_1) };
  const result = await makeRollMonths(dependencies).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.equal(result.value.state, "created");

  const months = await prisma.portfolioMonth.findMany({ where: { userId: user.userId }, orderBy: { referenceDate: "asc" } });
  assert.deepEqual(
    months.map((month) => [month.referenceDate.toISOString().slice(0, 7), month.status, month.closedAt !== null, month.autoCreatedAt !== null]),
    [
      ["2026-10", "REVIEWED", true, false],
      ["2026-11", "REVIEWED", true, false],
      ["2026-12", "DRAFT", false, true],
    ],
  );

  const novemberPosition = await prisma.position.findFirstOrThrow({ where: { portfolioMonthId: user.novemberId } });
  assert.equal(novemberPosition.unitPriceBrl?.toString(), "3150");
  assert.equal(novemberPosition.totalBrl.toString(), "6300");
  const novemberQuote = await prisma.marketQuote.findFirstOrThrow({ where: { referenceDate: date("2026-11-01"), symbol: user.symbol } });
  assert.equal(novemberQuote.valueBrl.toString(), "3150");
  assert.equal(novemberQuote.quoteDate?.toISOString().slice(0, 10), "2026-11-30");

  // O mês novo nasce do fechamento e já recebe a cotação do próprio mês (dia 1).
  const december = months[2];
  const decemberPosition = await prisma.position.findFirstOrThrow({ where: { portfolioMonthId: december.id } });
  assert.equal(decemberPosition.openingQuantity.toString(), "2");
  assert.equal(decemberPosition.unitPriceBrl?.toString(), "3200");

  // Outro usuário não vê nem dá OK no aviso deste.
  const stranger = await seed("estranho");
  const strangerNotice = await makeGetRolloverNotice({ prisma, userId: stranger.userId }).execute();
  assert.ok(strangerNotice.isRight());
  assert.equal(strangerNotice.value, null);
  const strangerAck = await makeAcknowledgeRolloverNotice({ prisma, userId: stranger.userId }).execute({ monthIds: [december.id] });
  assert.ok(strangerAck.isRight());
  assert.equal(strangerAck.value.acknowledged, 0);

  const notice = await makeGetRolloverNotice(dependencies).execute();
  assert.ok(notice.isRight());
  assert.deepEqual(notice.value, { monthIds: [december.id], months: ["2026-12"], closedMonth: "2026-11", closingDay: "2026-11-30" });
  const ack = await makeAcknowledgeRolloverNotice(dependencies).execute({ monthIds: [december.id] });
  assert.ok(ack.isRight());
  assert.equal(ack.value.acknowledged, 1);

  // De novo: nada a fazer.
  const again = await makeRollMonths(dependencies).execute({ automatic: true });
  assert.ok(again.isRight());
  assert.deepEqual(again.value, { state: "up-to-date", latestMonth: "2026-12", closed: [] });
});

test("mês reaberto fica aberto; fechar à mão guarda a primeira data", { skip: !isolated }, async () => {
  const user = await seed("reaberto");
  const dependencies = { prisma, userId: user.userId, clock: fixedClock(DEC_1) };
  await makeRollMonths(dependencies).execute({ automatic: true });
  const firstClose = (await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: user.novemberId } })).closedAt;

  await runAsUser(user.userId, () => setMonthOpen({ monthId: user.novemberId, open: true }));
  const later = await makeRollMonths({ ...dependencies, clock: fixedClock("2026-12-09T12:00:00Z") }).execute({ automatic: true });
  assert.ok(later.isRight());
  assert.deepEqual(later.value, { state: "up-to-date", latestMonth: "2026-12", closed: [] });
  assert.equal((await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: user.novemberId } })).status, "DRAFT");

  await runAsUser(user.userId, () => setMonthOpen({ monthId: user.novemberId, open: false }));
  const closed = await prisma.portfolioMonth.findUniqueOrThrow({ where: { id: user.novemberId } });
  assert.equal(closed.status, "REVIEWED");
  assert.equal(closed.closedAt?.getTime(), firstClose?.getTime());
});

test("backup sem `closedAt`: passado em rascunho volta como reaberto, sem o aviso", { skip: !isolated }, async () => {
  const user = await seed("backup");
  await makeRollMonths({ prisma, userId: user.userId, clock: fixedClock(DEC_1) }).execute({ automatic: true });
  const file = JSON.parse(JSON.stringify(await runAsUser(user.userId, () => exportBackup())));

  assert.ok(file.tables.portfolioMonths.every((month: Record<string, unknown>) => !("autoCreatedAt" in month) && !("creationNoticeSeenAt" in month)));

  // Um arquivo de antes da spec 141, com novembro reaberto.
  for (const month of file.tables.portfolioMonths) {
    delete month.closedAt;
    if (month.referenceDate.startsWith("2026-11")) month.status = "DRAFT";
  }
  await runAsUser(user.userId, () => restoreBackup(file));

  const november = await prisma.portfolioMonth.findFirstOrThrow({ where: { userId: user.userId, referenceDate: date("2026-11-01") } });
  assert.equal(november.status, "DRAFT");
  assert.ok(november.closedAt, "conta como já fechado: o job não o fecha");
  const december = await prisma.portfolioMonth.findFirstOrThrow({ where: { userId: user.userId, referenceDate: date("2026-12-01") } });
  assert.equal(december.autoCreatedAt, null);
});
