import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { SELIC_RATE_KEY } from "@/modules/quotes/application/selic-reference";
import { syncQuotes, type QuoteFetcher } from "@/modules/quotes/application/sync-quotes";
import { quoteFailure, type QuoteResult } from "@/modules/quotes/domain/quote-types";

// Spec 142, F2: caracterização do job das cotações no banco, antes e depois de virar caso de uso. Os provedores são
// falsos (sem rede). Os símbolos do teste são próprios; os das outras contas do schema recebem o último preço que já
// têm, para o job não mudar os valores delas. Só roda no schema descartável `teste`; em public é ignorado.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;

const NOW = new Date("2026-12-16T15:00:00.000Z");
const owners: string[] = [];
const symbols: string[] = [];
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function seed() {
  const userId = randomUUID();
  const tag = userId.slice(0, 8).toUpperCase();
  const ok = `F2OK-${tag}`;
  const bad = `F2BAD-${tag}`;
  owners.push(userId);
  symbols.push(ok, bad);
  await prisma.user.create({ data: { id: userId, name: "job", email: `${userId}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId, name: `Banco ${tag}`, normalizedName: `banco ${tag}` } });
  const account = await prisma.account.create({ data: { userId, institutionId: institution.id, name: "Conta" } });
  const month = await prisma.portfolioMonth.create({ data: { userId, referenceDate: date("2026-12-01"), status: "DRAFT" } });
  const positions: Record<string, string> = {};

  for (const symbol of [ok, bad]) {
    await prisma.quoteSymbol.create({ data: { symbol, instrumentType: "STOCK", baseCurrency: "USD", historySyncedUntil: date("2026-11-01") } });
    const asset = await prisma.asset.create({
      data: { userId, normalizedKey: `${symbol}-${userId}`, name: symbol, ticker: symbol, quoteSymbol: symbol, baseCurrency: "USD" },
    });
    const position = await prisma.position.create({
      data: { userId, portfolioMonthId: month.id, accountId: account.id, assetId: asset.id, quantity: 3, openingQuantity: 3, unitPriceBrl: 10, totalBrl: 30 },
    });
    positions[symbol] = position.id;
  }

  // Cotação digitada à mão: some quando a busca do símbolo dá certo no mês (spec 028).
  await prisma.manualQuote.create({ data: { userId, referenceDate: date("2026-12-01"), symbol: ok, instrumentType: "STOCK", baseCurrency: "USD", valueBrl: 11 } });

  return { userId, ok, bad, positions };
}

/** Provedor falso: preço fixo para os símbolos do teste; para os demais, o último preço que o banco já tem. */
function fakeFetcher(prices: Record<string, number>, failing: string[]): QuoteFetcher {
  return async (requests) =>
    Promise.all(
      requests.map(async (request): Promise<QuoteResult> => {
        if (failing.includes(request.symbol)) {
          return quoteFailure(request.symbol, "teste", "TEST_FAILURE", "Falha simulada.");
        }

        if (request.symbol in prices) {
          return { symbol: request.symbol, provider: "teste", status: "SUCCESS", valueBrl: prices[request.symbol], quoteDate: "2026-12-16" };
        }

        const last = await prisma.dailyQuote.findFirst({ where: { symbol: request.symbol }, orderBy: { quoteDate: "desc" } });
        return last
          ? { symbol: request.symbol, provider: "teste", status: "SUCCESS", valueBrl: Number(last.valueBrl), quoteDate: last.quoteDate.toISOString().slice(0, 10) }
          : quoteFailure(request.symbol, "teste", "NO_PRICE", "Sem preço no teste.");
      }),
    );
}

const offline = {
  now: NOW,
  loadHistory: async () => ({ provider: "teste", inserted: 0 }),
  fetchSelicRate: async () => {
    throw new Error("sem rede no teste");
  },
  fetchCdiRates: async () => [],
};

// A meta Selic é compartilhada e tenta uma vez por dia: o provedor falso deixaria a falha gravada para o job de verdade.
let selicBefore: Awaited<ReturnType<typeof prisma.referenceRate.findUnique>> = null;

before(async () => {
  if (!isolated) return;
  selicBefore = await prisma.referenceRate.findUnique({ where: { key: SELIC_RATE_KEY } });
});

after(async () => {
  if (!isolated) return;
  if (selicBefore) {
    await prisma.referenceRate.update({
      where: { key: SELIC_RATE_KEY },
      data: { lastAttemptAt: selicBefore.lastAttemptAt, errorMessage: selicBefore.errorMessage },
    });
  }
  const where = { userId: { in: owners } };
  await prisma.position.deleteMany({ where });
  await prisma.account.deleteMany({ where });
  await prisma.institution.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: owners } } });
  await prisma.marketQuote.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.dailyQuote.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.quoteRefreshResult.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.quoteSymbol.deleteMany({ where: { symbol: { in: symbols } } });
  await prisma.$disconnect();
});

test("execução: grava, reprecifica o mês corrente, registra a falha e depois fica em dia", { skip: !isolated }, async () => {
  const user = await seed();
  const outcome = await syncQuotes({ ...offline, prisma, fetchQuotes: fakeFetcher({ [user.ok]: 50 }, [user.bad]) });

  assert.equal(outcome.state, "done");
  if (outcome.state !== "done") return;
  assert.ok(outcome.succeeded.includes(user.ok));
  assert.deepEqual(outcome.failed.filter((failure) => failure.symbol === user.bad), [{ symbol: user.bad, errorCode: "TEST_FAILURE", errorMessage: "Falha simulada." }]);
  assert.equal(outcome.status, "COMPLETED_WITH_ISSUES");
  // A Selic tem cadência própria de 24 horas: o estado depende da última consulta, só a presença importa aqui.
  assert.ok(outcome.selic);

  const daily = await prisma.dailyQuote.findMany({ where: { symbol: { in: [user.ok, user.bad] } } });
  assert.deepEqual(daily.map((row) => [row.symbol, row.quoteDate.toISOString().slice(0, 10), row.valueBrl.toString(), row.runId === outcome.runId]), [[user.ok, "2026-12-16", "50", true]]);

  const monthQuote = await prisma.marketQuote.findFirstOrThrow({ where: { symbol: user.ok, referenceDate: date("2026-12-01") } });
  assert.deepEqual([monthQuote.valueBrl.toString(), monthQuote.quoteDate?.toISOString().slice(0, 10), monthQuote.carriedFrom], ["50", "2026-12-16", null]);
  assert.equal(await prisma.marketQuote.count({ where: { symbol: user.bad } }), 0);

  const okPosition = await prisma.position.findUniqueOrThrow({ where: { id: user.positions[user.ok] } });
  const badPosition = await prisma.position.findUniqueOrThrow({ where: { id: user.positions[user.bad] } });
  assert.deepEqual([okPosition.unitPriceBrl?.toString(), okPosition.totalBrl.toString()], ["50", "150"]);
  assert.deepEqual([badPosition.unitPriceBrl?.toString(), badPosition.totalBrl.toString()], ["10", "30"]);

  assert.equal(await prisma.manualQuote.count({ where: { userId: user.userId } }), 0);

  const [okSymbol, badSymbol] = await Promise.all([
    prisma.quoteSymbol.findUniqueOrThrow({ where: { symbol: user.ok } }),
    prisma.quoteSymbol.findUniqueOrThrow({ where: { symbol: user.bad } }),
  ]);
  assert.deepEqual([okSymbol.status, okSymbol.failureCount], ["ACTIVE", 0]);
  // O job grava o relógio da execução, que anda a partir de `now`.
  const elapsed = (okSymbol.lastSuccessAt?.getTime() ?? 0) - NOW.getTime();
  assert.ok(elapsed >= 0 && elapsed < 60_000, `lastSuccessAt a ${elapsed} ms de now`);
  assert.deepEqual([badSymbol.status, badSymbol.failureCount, badSymbol.lastErrorCode], ["ERROR", 1, "TEST_FAILURE"]);
  // Primeira falha: nova tentativa em 1 hora.
  assert.ok(badSymbol.nextAttemptAt && badSymbol.nextAttemptAt.getTime() > NOW.getTime() + 59 * 60 * 1000);

  const run = await prisma.quoteRefreshRun.findUniqueOrThrow({ where: { id: outcome.runId }, include: { results: true } });
  assert.equal(run.status, "COMPLETED_WITH_ISSUES");
  assert.equal(run.repricedMonth?.toISOString().slice(0, 10), "2026-12-01");
  assert.deepEqual(
    run.results.filter((result) => [user.ok, user.bad].includes(result.symbol)).map((result) => [result.symbol, result.status]).sort(),
    [[user.bad, "FAILED"], [user.ok, "SUCCESS"]],
  );

  // Logo depois, nada está devido: os símbolos em dia e o que falhou espera a nova tentativa.
  const again = await syncQuotes({ ...offline, now: new Date(NOW.getTime() + 60_000), prisma, fetchQuotes: fakeFetcher({}, []) });
  assert.equal(again.state, "idle");
});

test("outra execução em andamento: o job sai sem fazer nada", { skip: !isolated }, async () => {
  const running = await prisma.quoteRefreshRun.create({ data: { status: "RUNNING", quoteDate: date("2026-12-16"), startedAt: NOW } });

  try {
    const outcome = await syncQuotes({ ...offline, now: new Date(NOW.getTime() + 60_000), prisma, fetchQuotes: fakeFetcher({}, []) });
    assert.deepEqual(outcome.state === "busy" ? outcome.runId : null, running.id);
  } finally {
    await prisma.quoteRefreshRun.delete({ where: { id: running.id } });
  }
});
