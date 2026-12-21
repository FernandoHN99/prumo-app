import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { fixedClock } from "@/core/clock";
import { Decimal } from "@/core/decimal";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { DomainEvents } from "@/core/events/domain-events";
import { RollMonthsUseCase } from "@/modules/portfolio/application/use-cases/roll-months";
import { MonthClosedEvent } from "@/modules/portfolio/domain/events/month-closed";
import { MonthPosition, type MonthPositionProps } from "@/modules/portfolio/domain/month-position";
import { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";

import { day, InMemoryMonthRolloverUnitOfWork } from "../support/in-memory/month-rollover";

// Spec 142, F7: o mês da carteira como agregado (posições numa lista observada) e o evento de fechamento.

const position = (overrides: Partial<MonthPositionProps> = {}) =>
  MonthPosition.create({
    accountId: "acc",
    assetId: "voo",
    quantity: new Decimal(2),
    openingQuantity: new Decimal(1),
    calculationStartDate: null,
    unitPriceBrl: new Decimal(100),
    exchangeRateBrl: new Decimal(5),
    totalBrl: new Decimal(200),
    strategy: null,
    allocations: [],
    asset: { quoteSymbol: "VOO", autoIncome: false },
    ...overrides,
  });

const november = () =>
  PortfolioMonth.restore(
    { ownerId: "user-1", referenceDate: day("2026-11-01"), status: "REVIEWED", closedAt: day("2026-11-30"), autoCreatedAt: null, creationNoticeSeenAt: null },
    new UniqueEntityId("nov"),
  );

afterEach(() => {
  DomainEvents.clearHandlers();
  DomainEvents.clearMarkedAggregates();
});

test("abrir o mês seguinte: posições zeradas ficam; o fechamento vira a base; só o histórico reprecifica", () => {
  const source = november();
  const fixedIncome = position({
    assetId: "cdb",
    quantity: new Decimal(1),
    unitPriceBrl: null,
    exchangeRateBrl: null,
    totalBrl: new Decimal(1000),
    asset: { quoteSymbol: null, autoIncome: true },
    allocations: [{ assetClass: "RENDA_FIXA", subclass: "Pós-fixado", duration: "CURTO", weight: new Decimal(100), ratePercent: new Decimal(100) }],
  });
  source.loadPositions([position(), position({ assetId: "liquidado", quantity: new Decimal(0) }), fixedIncome]);

  const december = source.openNext(day("2026-12-01"), {
    autoCreatedAt: day("2026-12-01"),
    pricing: (item) => (item.quoteSymbol === "VOO" ? { price: new Decimal(150), usdRate: new Decimal(6) } : { price: null, usdRate: null }),
  });

  assert.equal(december.positions.getNewItems().length, 2);
  const [voo, cdb] = december.positions.getItems();
  assert.equal(voo.openingQuantity.toString(), "2");
  assert.deepEqual([voo.unitPriceBrl?.toString(), voo.totalBrl.toString(), voo.exchangeRateBrl?.toString()], ["150", "300", "6"]);
  assert.equal(cdb.calculationStartDate?.getTime(), day("2026-12-01").getTime(), "rendimento automático recomeça no dia 1");
  assert.equal(cdb.totalBrl.toString(), "1000");
  assert.equal(december.autoCreatedAt?.getTime(), day("2026-12-01").getTime());
});

test("abrir o mês seguinte sem carregar as posições é um erro de programação", () => {
  assert.throws(() => november().openNext(day("2026-12-01"), { autoCreatedAt: null }), /não foram carregadas/);
});

test("lista observada: a mesma conta e ativo é a mesma posição", () => {
  const month = november();
  const voo = position();
  month.loadPositions([voo]);
  month.positions.add(position());
  month.positions.remove(voo);
  assert.equal(month.positions.getNewItems().length, 0);
  assert.equal(month.positions.getRemovedItems().length, 1);
});

test("fechar registra o evento uma vez; fechar o que já está fechado não", () => {
  const month = PortfolioMonth.create({ ownerId: "user-1", referenceDate: day("2026-11-01"), autoCreatedAt: null });
  month.close(day("2026-12-01"), "automatic");
  month.close(day("2026-12-02"), "user");
  assert.equal(month.domainEvents.length, 1);
  assert.ok(month.domainEvents[0] instanceof MonthClosedEvent);
});

test("a virada publica 'competência fechada' depois de gravar", async () => {
  const unitOfWork = new InMemoryMonthRolloverUnitOfWork();
  unitOfWork.store.addMonth("2026-11-01");
  const seen: { month: string; by: string; owner: string }[] = [];
  DomainEvents.register((event: MonthClosedEvent) => {
    seen.push({ month: event.month.referenceDate.toISOString().slice(0, 7), by: event.closedBy, owner: event.month.ownerId });
  }, MonthClosedEvent);

  const result = await new RollMonthsUseCase(unitOfWork, fixedClock("2026-12-01T03:30:00.000Z")).execute({ automatic: true });

  assert.ok(result.isRight());
  assert.deepEqual(seen, [{ month: "2026-11", by: "automatic", owner: "user-1" }]);
});
