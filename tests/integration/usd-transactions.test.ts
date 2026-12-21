import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { MonthEditError } from "@/modules/portfolio/application/month-editing";
import { getPortfolioMonths } from "@/modules/portfolio/application/get-portfolio-months";
import { getPositionHistory } from "@/modules/portfolio/application/get-position-history";
import { addTransaction, updateTransaction } from "@/modules/portfolio/application/position-transactions";

// Spec 113, no banco: custo em dólar das compras e vendas de um ETF cotado em USD (valor em US$, câmbio e
// origem de cada um), o fallback pelo câmbio da data e o rendimento em dólar da página da posição. Só grava
// no schema descartável `teste` (pnpm db:test-schema create teste); em public é ignorado.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const user = randomUUID();
const referenceDate = new Date("2026-11-01T00:00:00.000Z");
let monthId = "";
let accountId = "";
let assetId = "";
let brlAssetId = "";
let positionId = "";
let brlPositionId = "";
let realQuotes: Awaited<ReturnType<typeof prisma.dailyQuote.findMany>> = [];
let realMarket: Awaited<ReturnType<typeof prisma.marketQuote.findMany>> = [];

before(async () => {
  if (!isolated) return;
  await prisma.user.create({ data: { id: user, name: "USD", email: `${user}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId: user, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId: user, name: "Corretora USD", normalizedName: "corretora usd" } });
  accountId = (await prisma.account.create({ data: { userId: user, institutionId: institution.id, name: "Principal" } })).id;
  monthId = (await prisma.portfolioMonth.create({ data: { userId: user, referenceDate, status: "DRAFT" } })).id;
  assetId = (await prisma.asset.create({ data: { userId: user, normalizedKey: `etf-${user}`, name: "ETF USD", ticker: "TUSD", quoteSymbol: "TUSD", baseCurrency: "USD" } })).id;
  brlAssetId = (await prisma.asset.create({ data: { userId: user, normalizedKey: `acao-${user}`, name: "Ação BR", ticker: "TBRL", quoteSymbol: "TBRL", baseCurrency: "BRL" } })).id;
  positionId = (await prisma.position.create({ data: { userId: user, portfolioMonthId: monthId, accountId, assetId, quantity: 0, openingQuantity: 0, unitPriceBrl: "330", exchangeRateBrl: "5.5", totalBrl: "0" } })).id;
  brlPositionId = (await prisma.position.create({ data: { userId: user, portfolioMonthId: monthId, accountId, assetId: brlAssetId, quantity: 0, openingQuantity: 0, unitPriceBrl: "10", totalBrl: "0" } })).id;

  // O schema pode já ter o câmbio de verdade destes dias: sai durante o teste e volta no fim.
  realQuotes = await prisma.dailyQuote.findMany({ where: { symbol: "USD", quoteDate: { gte: new Date("2026-11-01"), lte: new Date("2026-11-30") } } });
  realMarket = await prisma.marketQuote.findMany({ where: { symbol: "USD", referenceDate } });
  await prisma.dailyQuote.deleteMany({ where: { id: { in: realQuotes.map((quote) => quote.id) } } });
  await prisma.marketQuote.deleteMany({ where: { symbol: "USD", referenceDate } });

  // Dólar do dia (compartilhado): 5,00 no dia 2, 5,50 no dia 5.
  await prisma.dailyQuote.createMany({
    data: [
      { symbol: "USD", quoteDate: new Date("2026-11-02"), instrumentType: "FIAT", baseCurrency: "USD", valueBrl: "5", provider: "teste", fetchedAt: new Date() },
      { symbol: "USD", quoteDate: new Date("2026-11-05"), instrumentType: "FIAT", baseCurrency: "USD", valueBrl: "5.5", provider: "teste", fetchedAt: new Date() },
    ],
    skipDuplicates: true,
  });
  await prisma.marketQuote.createMany({
    data: [
      { referenceDate, symbol: "USD", instrumentType: "FIAT", baseCurrency: "USD", valueBrl: "5.5" },
      { referenceDate, symbol: "TUSD", instrumentType: "ETF", baseCurrency: "USD", valueBrl: "330" },
    ],
    skipDuplicates: true,
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.position.deleteMany({ where: { userId: user } });
  await prisma.asset.deleteMany({ where: { userId: user } });
  await prisma.account.deleteMany({ where: { userId: user } });
  await prisma.institution.deleteMany({ where: { userId: user } });
  await prisma.user.deleteMany({ where: { id: user } });
  await prisma.dailyQuote.deleteMany({ where: { provider: "teste" } });
  await prisma.marketQuote.deleteMany({ where: { symbol: { in: ["TUSD", "USD"] }, referenceDate } });
  await prisma.dailyQuote.createMany({ data: realQuotes });
  await prisma.marketQuote.createMany({ data: realMarket });
  await prisma.$disconnect();
});

const buy = (extra: Record<string, string | null>) => ({
  positionId,
  kind: "CONTRIBUTION" as const,
  occurredOn: "2026-11-02",
  quantity: "10",
  unitPriceBrl: null,
  amountBrl: "",
  ...extra,
});

test("só o US$: o R$ sai do câmbio da data e o câmbio fica estimado", { skip: !isolated }, async () => {
  await runAsUser(user, () => addTransaction({ monthId, transaction: buy({ amountUsd: "1000" }) }));
  const row = await prisma.positionTransaction.findFirstOrThrow({ where: { positionId }, orderBy: { createdAt: "desc" } });

  assert.equal(row.amountUsd?.toString(), "1000");
  assert.equal(row.amountBrl.toString(), "5000");
  assert.equal(row.exchangeRateBrl?.toString(), "5");
  assert.equal(row.amountUsdSource, "INFORMED");
  assert.equal(row.exchangeRateSource, "ESTIMATED");
  assert.equal((await prisma.position.findUniqueOrThrow({ where: { id: positionId } })).quantity.toString(), "10");
});

test("US$ e R$ informados: o câmbio é R$ ÷ US$ e as duas origens são informadas", { skip: !isolated }, async () => {
  await runAsUser(user, () => addTransaction({ monthId, transaction: buy({ occurredOn: "2026-11-05", amountUsd: "1000", amountBrl: "5450" }) }));
  const row = await prisma.positionTransaction.findFirstOrThrow({ where: { positionId, occurredOn: new Date("2026-11-05") } });

  assert.equal(row.exchangeRateBrl?.toString(), "5.45");
  assert.equal(row.amountUsdSource, "INFORMED");
  assert.equal(row.exchangeRateSource, "INFORMED");
});

test("só o R$ (fluxo antigo): o US$ é estimado pelo câmbio da data", { skip: !isolated }, async () => {
  await runAsUser(user, () => addTransaction({ monthId, transaction: buy({ occurredOn: "2026-11-03", quantity: "2", amountBrl: "1000" }) }));
  const row = await prisma.positionTransaction.findFirstOrThrow({ where: { positionId, occurredOn: new Date("2026-11-03") } });

  // O dia 3 não tem cotação: vale a do dia útil anterior (dia 2, 5,00).
  assert.equal(row.amountUsd?.toString(), "200");
  assert.equal(row.amountUsdSource, "ESTIMATED");
});

test("corrigir só a observação mantém o US$ gravado; mudar o valor em R$ volta a estimar", { skip: !isolated }, async () => {
  const row = await prisma.positionTransaction.findFirstOrThrow({ where: { positionId, occurredOn: new Date("2026-11-05") } });
  const same = { ...buy({ occurredOn: "2026-11-05", amountBrl: "5450" }), note: "ajuste" };

  await runAsUser(user, () => updateTransaction({ monthId, transactionId: row.id, transaction: same }));
  const kept = await prisma.positionTransaction.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(kept.amountUsd?.toString(), "1000");
  assert.equal(kept.amountUsdSource, "INFORMED");

  await runAsUser(user, () => updateTransaction({ monthId, transactionId: row.id, transaction: { ...same, amountBrl: "5500" } }));
  const estimated = await prisma.positionTransaction.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(estimated.amountUsd?.toString(), "1000");
  assert.equal(estimated.amountUsdSource, "ESTIMATED");
});

test("sem câmbio da data e sem US$, o registro fica só em reais e a leitura estima depois", { skip: !isolated }, async () => {
  await runAsUser(user, () => addTransaction({ monthId, transaction: buy({ occurredOn: "2026-11-04", quantity: "1", amountBrl: "500" }) }));
  // 04/11 está a 2 dias do dia 2 (5,00): há câmbio. Já o US$ sem câmbio algum exige ser informado.
  await assert.rejects(
    () => runAsUser(user, () => addTransaction({ monthId, transaction: buy({ occurredOn: "2026-11-02", amountUsd: null, amountBrl: "" }) })),
    MonthEditError,
  );
});

test("valor em US$ num ativo que não é em dólar é recusado", { skip: !isolated }, async () => {
  await assert.rejects(
    () =>
      runAsUser(user, () =>
        addTransaction({ monthId, transaction: { positionId: brlPositionId, kind: "CONTRIBUTION", occurredOn: "2026-11-02", quantity: "1", unitPriceBrl: null, amountBrl: "10", amountUsd: "2" } }),
      ),
    /em dólar/,
  );
});

test("a página da posição calcula o rendimento do ativo em US$ e o efeito cambial", { skip: !isolated }, async () => {
  const months = await runAsUser(user, () => getPortfolioMonths());
  const selected = months.find((month) => month.id === monthId)!;
  const history = await runAsUser(user, () => getPositionHistory({ accountId, assetId, months, selected }));
  const usd = history?.usd;

  assert.ok(usd?.ok, JSON.stringify(usd));
  if (!usd.ok) return;
  // Posição: 10 + 10 + 2 + 1 = 23 cotas a US$ 60 (330 ÷ 5,5) = US$ 1.380; custo: 1.000 + 1.000 + 200 + 100 = US$ 2.300.
  assert.equal(usd.performance.valueUsd, 1380);
  assert.equal(usd.performance.costUsd, 2300);
  assert.equal(usd.performance.assetGainUsd, -920);
  assert.equal(usd.performance.approximate, true);
  assert.equal(usd.performance.currentRate, 5.5);
});
