import assert from "node:assert/strict";
import { test } from "node:test";

import { fixedClock } from "@/core/clock";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { RollMonthsUseCase } from "@/modules/portfolio/application/use-cases/roll-months";
import { AcknowledgeRolloverNoticeUseCase, GetRolloverNoticeUseCase } from "@/modules/portfolio/application/use-cases/rollover-notice";
import { monthsToCreate, pickClosingQuotes } from "@/modules/portfolio/domain/month-closing";
import { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";
import { toDateKey } from "@/modules/quotes/domain/calendar";

import { day, InMemoryMonthRolloverUnitOfWork } from "../support/in-memory/month-rollover";

// Spec 141 (piloto da spec 142): fechamento e criação automáticos da competência, sem banco. O relógio é o de São
// Paulo: 2026-12-01T03:30Z é 00:30 do dia 1 em Brasília.

const DEC_1 = "2026-12-01T03:30:00.000Z";
const DEC_5 = "2026-12-05T15:00:00.000Z";

function scenario() {
  const unitOfWork = new InMemoryMonthRolloverUnitOfWork();
  const { store } = unitOfWork;
  store.addMonth("2026-10-01", { status: "REVIEWED", closedAt: day("2026-11-02") });
  const november = store.addMonth("2026-11-01");
  store.positions.push(
    { monthId: november.id, symbol: "VOO", quantity: 2, unitPrice: 3000, total: 6000, exchangeRate: 5 },
    { monthId: november.id, symbol: "BTC", quantity: 0.5, unitPrice: 500000, total: 250000, exchangeRate: null },
    { monthId: november.id, symbol: null, quantity: 1000, unitPrice: null, total: 1000, exchangeRate: null },
    { monthId: november.id, symbol: "TD:LTN-2029", quantity: 1, unitPrice: 800, total: 800, exchangeRate: null },
  );
  store.daily.push(
    { symbol: "VOO", quoteDate: day("2026-11-27"), valueBrl: "3100" },
    // 28 e 29/11 são fim de semana: o último pregão é sexta, 27/11; 30/11 é segunda.
    { symbol: "VOO", quoteDate: day("2026-11-30"), valueBrl: "3150" },
    { symbol: "VOO", quoteDate: day("2026-12-01"), valueBrl: "9999" },
    { symbol: "BTC", quoteDate: day("2026-11-30"), valueBrl: "510000" },
    { symbol: "BTC", quoteDate: day("2026-12-04"), valueBrl: "9999" },
    { symbol: "USD", quoteDate: day("2026-11-30"), valueBrl: "5.40" },
  );
  return { unitOfWork, store };
}

test("meses que faltam até o corrente", () => {
  assert.deepEqual(monthsToCreate(day("2026-09-01"), day("2026-12-01")).map(toDateKey), ["2026-10-01", "2026-11-01", "2026-12-01"]);
  assert.deepEqual(monthsToCreate(day("2026-12-01"), day("2026-12-01")), []);
});

test("cotação de fechamento: a última até o último dia, nunca depois", () => {
  const quotes = pickClosingQuotes(
    [
      { symbol: "VOO", quoteDate: day("2026-10-29"), valueBrl: "1" },
      { symbol: "VOO", quoteDate: day("2026-10-30"), valueBrl: "2" },
      { symbol: "VOO", quoteDate: day("2026-11-02"), valueBrl: "3" },
      { symbol: "XLE", quoteDate: day("2026-11-03"), valueBrl: "4" },
    ],
    // 31/10/2026 é sábado: vale o pregão de sexta, 30/10.
    day("2026-10-31"),
  );
  assert.equal(quotes.get("VOO")?.valueBrl, "2");
  assert.equal(quotes.has("XLE"), false);
});

test("entidade: o job fecha só o rascunho passado que nunca foi fechado", () => {
  const props = { ownerId: "user-1", referenceDate: day("2026-11-01"), autoCreatedAt: null, creationNoticeSeenAt: null };
  const id = new UniqueEntityId("m");
  const current = day("2026-12-01");
  assert.equal(PortfolioMonth.restore({ ...props, status: "DRAFT", closedAt: null }, id).isPendingAutoClose(current), true);
  // Reaberto à mão: já tem a data do primeiro fechamento.
  assert.equal(PortfolioMonth.restore({ ...props, status: "DRAFT", closedAt: day("2026-12-02") }, id).isPendingAutoClose(current), false);
  assert.equal(PortfolioMonth.restore({ ...props, status: "DRAFT", closedAt: null }, id).isPendingAutoClose(day("2026-11-01")), false);

  const month = PortfolioMonth.restore({ ...props, status: "DRAFT", closedAt: day("2026-12-02") }, id);
  month.close(day("2026-12-09"), "user");
  assert.equal(month.closedAt?.getTime(), day("2026-12-02").getTime());
});

test("no dia 1, fecha novembro pelo dia 30 e cria dezembro com o aviso", async () => {
  const { unitOfWork, store } = scenario();
  const result = await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_1)).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.equal(result.value.state, "created");
  if (result.value.state !== "created") return;

  assert.deepEqual(result.value.closed, [
    { month: "2026-11", closingDay: "2026-11-30", repriced: ["BTC", "USD", "VOO"], kept: ["TD:LTN-2029"] },
  ]);
  assert.deepEqual(
    result.value.months.map((month) => [month.month, month.sourceMonth, month.isCurrent]),
    [["2026-12", "2026-11", true]],
  );

  const november = store.month("2026-11-01")!;
  assert.equal(november.status, "REVIEWED");
  assert.ok(november.closedAt);
  // Rendimento automático até o fim do mês (o dia 1 do seguinte, exclusivo).
  assert.equal(store.incomeValuedUntil.get("2026-11-01"), "2026-12-01");

  const [voo, btc, cash, treasury] = store.positionsOf("2026-11-01");
  assert.deepEqual([voo.unitPrice, voo.total, voo.exchangeRate], [3150, 6300, 5.4]);
  assert.deepEqual([btc.unitPrice, btc.total], [510000, 255000]);
  assert.equal(cash.total, 1000);
  assert.equal(treasury.total, 800);

  const december = store.month("2026-12-01")!;
  assert.equal(december.status, "DRAFT");
  assert.ok(december.autoCreatedAt);
  assert.equal(store.positionsOf("2026-12-01").length, 4);
});

test("rodar no dia 1 ou no dia 5 dá os mesmos valores de fechamento", async () => {
  const first = scenario();
  const fifth = scenario();
  await new RollMonthsUseCase(first.unitOfWork, fixedClock(DEC_1)).execute({ automatic: true });
  await new RollMonthsUseCase(fifth.unitOfWork, fixedClock(DEC_5)).execute({ automatic: true });

  assert.deepEqual(fifth.store.positionsOf("2026-11-01"), first.store.positionsOf("2026-11-01").map((position) => ({ ...position, monthId: fifth.store.month("2026-11-01")!.id })));
  assert.deepEqual(fifth.store.monthQuotes, first.store.monthQuotes);
});

test("rodar de novo não muda nada", async () => {
  const { unitOfWork, store } = scenario();
  const useCase = new RollMonthsUseCase(unitOfWork, fixedClock(DEC_1));
  await useCase.execute({ automatic: true });
  const before = JSON.stringify(store);
  const again = await useCase.execute({ automatic: true });

  assert.ok(again.isRight());
  assert.deepEqual(again.value, { state: "up-to-date", latestMonth: "2026-12", closed: [] });
  assert.equal(JSON.stringify(store), before);
});

test("um mês reaberto à mão não é fechado pelo job", async () => {
  const { unitOfWork, store } = scenario();
  await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_1)).execute({ automatic: true });

  const november = store.month("2026-11-01")!;
  november.status = "DRAFT";
  const result = await new RollMonthsUseCase(unitOfWork, fixedClock("2026-12-10T12:00:00.000Z")).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.deepEqual(result.value, { state: "up-to-date", latestMonth: "2026-12", closed: [] });
  assert.equal(november.status, "DRAFT");
});

test("cotação digitada à mão no mês fica como está", async () => {
  const { unitOfWork, store } = scenario();
  store.manual.push({ month: "2026-11-01", symbol: "BTC" });
  const result = await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_1)).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.equal(result.value.state, "created");
  if (result.value.state !== "created") return;
  assert.deepEqual(result.value.closed[0].kept, ["BTC", "TD:LTN-2029"]);
  assert.equal(store.positionsOf("2026-11-01")[1].unitPrice, 500000);
});

test("job parado por meses: fecha cada mês do meio pelo último dia dele", async () => {
  const unitOfWork = new InMemoryMonthRolloverUnitOfWork();
  const { store } = unitOfWork;
  const september = store.addMonth("2026-09-01");
  store.positions.push({ monthId: september.id, symbol: "VOO", quantity: 1, unitPrice: 2900, total: 2900, exchangeRate: null });
  store.daily.push(
    { symbol: "VOO", quoteDate: day("2026-09-30"), valueBrl: "2950" },
    { symbol: "VOO", quoteDate: day("2026-10-30"), valueBrl: "3000" },
    { symbol: "VOO", quoteDate: day("2026-11-30"), valueBrl: "3100" },
  );

  const result = await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_5)).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.equal(result.value.state, "created");
  if (result.value.state !== "created") return;
  assert.deepEqual(result.value.closed.map((month) => [month.month, month.closingDay]), [
    ["2026-09", "2026-09-30"],
    ["2026-10", "2026-10-31"],
    ["2026-11", "2026-11-30"],
  ]);
  assert.deepEqual(result.value.months.map((month) => month.month), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(
    ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"].map((month) => [store.month(month)!.status, store.positionsOf(month)[0].total]),
    [["REVIEWED", 2950], ["REVIEWED", 3000], ["REVIEWED", 3100], ["DRAFT", 3100]],
  );
});

test("conta nova ganha a primeira competência, vazia e aberta", async () => {
  const unitOfWork = new InMemoryMonthRolloverUnitOfWork();
  const result = await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_5)).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.deepEqual(result.value, { state: "started", month: "2026-12" });
  assert.equal(unitOfWork.store.month("2026-12-01")?.autoCreatedAt, null);
});

test("virada pedida pelo usuário não gera aviso", async () => {
  const { unitOfWork } = scenario();
  await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_1)).execute({ automatic: false });
  const notice = await new GetRolloverNoticeUseCase(unitOfWork).execute();

  assert.ok(notice.isRight());
  assert.equal(notice.value, null);
});

test("aviso: mostra o mês criado e o fechado, e some depois do OK", async () => {
  const { unitOfWork, store } = scenario();
  await new RollMonthsUseCase(unitOfWork, fixedClock(DEC_1)).execute({ automatic: true });

  const notice = await new GetRolloverNoticeUseCase(unitOfWork).execute();
  assert.ok(notice.isRight());
  const december = store.month("2026-12-01")!;
  assert.deepEqual(notice.value, { monthIds: [december.id], months: ["2026-12"], closedMonth: "2026-11", closingDay: "2026-11-30" });

  const acknowledge = new AcknowledgeRolloverNoticeUseCase(unitOfWork, fixedClock(DEC_5));
  const ack = await acknowledge.execute({ monthIds: [december.id, "de-outro-usuario"] });
  assert.ok(ack.isRight());
  assert.deepEqual(ack.value, { acknowledged: 1 });
  assert.ok(december.creationNoticeSeenAt);

  const after = await new GetRolloverNoticeUseCase(unitOfWork).execute();
  assert.ok(after.isRight());
  assert.equal(after.value, null);
});
