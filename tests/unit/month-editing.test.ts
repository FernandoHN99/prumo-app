import assert from "node:assert/strict";
import { test } from "node:test";

import { fixedClock } from "@/core/clock";
import { Decimal } from "@/core/decimal";
import { AddPositionUseCase } from "@/modules/portfolio/application/use-cases/month-editing/add-position";
import { CloneLatestMonthUseCase } from "@/modules/portfolio/application/use-cases/month-editing/clone-latest-month";
import { MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { RemovePositionUseCase } from "@/modules/portfolio/application/use-cases/month-editing/remove-position";
import { SetMonthOpenUseCase } from "@/modules/portfolio/application/use-cases/month-editing/set-month-open";
import { UndoChangeUseCase } from "@/modules/portfolio/application/use-cases/month-editing/undo-change";
import { UpdateMonthQuotesUseCase } from "@/modules/portfolio/application/use-cases/month-editing/update-month-quotes";
import { parseAllocations, transactionDay } from "@/modules/portfolio/domain/month-edit-rules";
import { NO_REDEMPTION } from "@/modules/portfolio/domain/redemption";

import { InMemoryMonthEditUnitOfWork } from "../support/in-memory/month-editing";

// Spec 142, F4: os casos de uso da edição da carteira sem banco. Os nomes do teste dizem a regra conferida.

const stocks = [{ assetClass: "Renda Variável", subclass: "Ações EUA", duration: NO_REDEMPTION, weightPercent: "100" }];
const noTickers = { read: () => null };

function scenario() {
  const unitOfWork = new InMemoryMonthEditUnitOfWork();
  const { store } = unitOfWork;
  const month = store.addMonth("2026-12-01");
  store.accounts.push({ id: "account-1", institutionName: "Banco" });
  store.assets.push({ id: "etf", quoteSymbol: "VOO", baseCurrency: "BRL", name: "ETF" });
  store.quote("VOO", "100");
  return { unitOfWork, store, month, editor: new MonthEditor(unitOfWork, true) };
}

test("domínio: rateio soma 100% e dia da movimentação no mês", () => {
  assert.throws(() => parseAllocations([{ ...stocks[0], weightPercent: "60" }]), /somam 60\.00%/);
  assert.throws(() => parseAllocations([]), /ao menos uma classificação/);
  assert.equal(parseAllocations(stocks)[0].weight.toString(), "1");
  // Mês passado reaberto: o último dia; mês corrente: hoje.
  assert.equal(transactionDay(new Date("2026-10-01"), new Date("2026-12-16T15:00:00Z")).toISOString().slice(0, 10), "2026-10-31");
  assert.equal(transactionDay(new Date("2026-12-01"), new Date("2026-12-16T15:00:00Z")).toISOString().slice(0, 10), "2026-12-16");
});

test("incluir: quantidade × cotação, saldo inicial e desfazer", async () => {
  const { store, month, editor } = scenario();
  const result = await new AddPositionUseCase(editor, noTickers).execute({
    monthId: month.id,
    addition: { accountId: "account-1", assetId: "etf", value: "2", strategy: " Longo prazo ", allocations: stocks },
  });

  assert.ok(result.isRight());
  assert.ok(result.value.undoToken);
  const [position] = store.positions;
  assert.deepEqual([position.quantity.toString(), position.unitPriceBrl?.toString(), position.totalBrl.toString(), position.strategy], ["2", "100", "200", "Longo prazo"]);
  assert.deepEqual(store.transactions.map((entry) => [entry.kind, entry.amountBrl.toString()]), [["OPENING", "200"]]);
});

test("incluir pelo valor em reais tira a quantidade da cotação", async () => {
  const { store, month, editor } = scenario();
  await new AddPositionUseCase(editor, noTickers).execute({
    monthId: month.id,
    addition: { accountId: "account-1", assetId: "etf", value: "250", valueKind: "amount", strategy: null, allocations: stocks },
  });

  assert.deepEqual([store.positions[0].quantity.toString(), store.positions[0].totalBrl.toString()], ["2.5", "250"]);
});

test("incluir recusa posição repetida e ativo sem cotação, sem gravar nada", async () => {
  const { store, month, editor } = scenario();
  const add = new AddPositionUseCase(editor, noTickers);
  const addition = { accountId: "account-1", assetId: "etf", value: "1", strategy: null, allocations: stocks };
  await add.execute({ monthId: month.id, addition });

  const repeated = await add.execute({ monthId: month.id, addition });
  assert.ok(repeated.isLeft());
  assert.match(repeated.value.message, /já possui posição/);

  store.assets.push({ id: "xle", quoteSymbol: "XLE", baseCurrency: "BRL", name: "XLE" });
  const unquoted = await add.execute({ monthId: month.id, addition: { ...addition, assetId: "xle" } });
  assert.ok(unquoted.isLeft());
  assert.match(unquoted.value.message, /Não há cotação de XLE/);
  assert.equal(store.positions.length, 1);
});

test("mês fechado não aceita edição; falha inesperada vira mensagem genérica", async () => {
  const { store, month, unitOfWork, editor } = scenario();
  month.status = "REVIEWED";
  const closed = await new RemovePositionUseCase(editor).execute({ monthId: month.id, positionId: "x" });
  assert.ok(closed.isLeft());
  assert.match(closed.value.message, /Este mês está fechado/);

  month.status = "DRAFT";
  const originalError = console.error;
  console.error = () => undefined;
  try {
    const broken = await new MonthEditor(unitOfWork, true).edit(month.id, async () => {
      throw new Error("banco caiu");
    });
    assert.ok(broken.isLeft());
    assert.equal(broken.value.message, "Não foi possível salvar. Nenhuma alteração foi aplicada.");
  } finally {
    console.error = originalError;
  }
  assert.equal(store.undo.size, 0);
});

test("sem desfazer (MCP), nenhuma fotografia é guardada", async () => {
  const { store, month, unitOfWork } = scenario();
  const position = store.addPosition({ monthId: month.id, accountId: "account-1", assetId: "etf", quantity: new Decimal(1), unitPriceBrl: null, exchangeRateBrl: null, totalBrl: new Decimal(1), strategy: null });
  const result = await new RemovePositionUseCase(new MonthEditor(unitOfWork, false)).execute({ monthId: month.id, positionId: position.id });

  assert.ok(result.isRight());
  assert.equal(result.value.undoToken, undefined);
  assert.equal(store.undo.size, 0);
});

test("remover e desfazer; desfazer de novo ou depois de outra mudança é recusado", async () => {
  const { store, month, unitOfWork, editor } = scenario();
  const position = store.addPosition({ monthId: month.id, accountId: "account-1", assetId: "etf", quantity: new Decimal(1), unitPriceBrl: null, exchangeRateBrl: null, totalBrl: new Decimal(100), strategy: null });
  const removed = await new RemovePositionUseCase(editor).execute({ monthId: month.id, positionId: position.id });
  assert.ok(removed.isRight());
  assert.equal(store.positions.length, 0);

  const undo = new UndoChangeUseCase(unitOfWork);
  const restored = await undo.execute(removed.value.undoToken!);
  assert.ok(restored.isRight());
  assert.equal(store.positions.length, 1);
  assert.ok((await undo.execute(removed.value.undoToken!)).isLeft());

  const again = await new RemovePositionUseCase(editor).execute({ monthId: month.id, positionId: position.id });
  assert.ok(again.isRight());
  store.positions.push({ ...position, id: "outra" });
  const stale = await undo.execute(again.value.undoToken!);
  assert.ok(stale.isLeft());
  assert.match(stale.value.message, /mudou depois desta alteração/);
});

test("cotação à mão só para símbolo repetido ou com falha; reprecifica e troca o câmbio", async () => {
  const { store, month, editor } = scenario();
  store.addPosition({ monthId: month.id, accountId: "account-1", assetId: "etf", quantity: new Decimal(3), unitPriceBrl: new Decimal(100), exchangeRateBrl: new Decimal(5), totalBrl: new Decimal(300), strategy: null });
  const update = new UpdateMonthQuotesUseCase(editor);

  const locked = await update.execute({ monthId: month.id, quotes: [{ symbol: "VOO", valueBrl: "120" }] });
  assert.ok(locked.isLeft());
  assert.match(locked.value.message, /VOO vem da atualização automática/);

  store.failed.add("VOO");
  store.quote("USD", "5", { carriedFrom: new Date("2026-11-01") });
  const saved = await update.execute({ monthId: month.id, quotes: [{ symbol: "VOO", valueBrl: "120,5" }, { symbol: "USD", valueBrl: "5.4" }] });
  assert.ok(saved.isRight());
  assert.deepEqual([store.positions[0].unitPriceBrl?.toString(), store.positions[0].totalBrl.toString(), store.positions[0].exchangeRateBrl?.toString()], ["120.5", "361.5", "5.4"]);
  assert.deepEqual(store.manual.map((quote) => quote.symbol).sort(), ["USD", "VOO"]);

  const repeated = await update.execute({ monthId: month.id, quotes: [{ symbol: "VOO", valueBrl: "1" }, { symbol: "VOO", valueBrl: "2" }] });
  assert.ok(repeated.isLeft());
  assert.match(repeated.value.message, /repetidas/);
});

test("fechar guarda a primeira data; abrir não a apaga; repetir avisa", async () => {
  const { month, unitOfWork } = scenario();
  const setOpen = new SetMonthOpenUseCase(unitOfWork, fixedClock("2026-12-20T12:00:00Z"));

  assert.ok((await setOpen.execute({ monthId: month.id, open: false })).isRight());
  assert.equal(month.closedAt?.toISOString(), "2026-12-20T12:00:00.000Z");
  assert.ok((await setOpen.execute({ monthId: month.id, open: true })).isRight());
  assert.equal(month.status, "DRAFT");
  assert.equal(month.closedAt?.toISOString(), "2026-12-20T12:00:00.000Z");

  const again = await new SetMonthOpenUseCase(unitOfWork, fixedClock("2026-12-21T12:00:00Z")).execute({ monthId: month.id, open: true });
  assert.ok(again.isLeft());
  assert.match(again.value.message, /já está aberto/);
});

test("clonar: só até o mês corrente, copia posições e repete as cotações", async () => {
  const unitOfWork = new InMemoryMonthEditUnitOfWork();
  const { store } = unitOfWork;
  const november = store.addMonth("2026-11-01", "REVIEWED");
  store.assets.push({ id: "etf", quoteSymbol: "VOO", baseCurrency: "BRL", name: "ETF" });
  store.addPosition({ monthId: november.id, accountId: "a", assetId: "etf", quantity: new Decimal(2), unitPriceBrl: new Decimal(90), exchangeRateBrl: null, totalBrl: new Decimal(180), strategy: "Longo prazo" });
  store.addPosition({ monthId: november.id, accountId: "a", assetId: "liquidado", quantity: new Decimal(0), unitPriceBrl: null, exchangeRateBrl: null, totalBrl: new Decimal(0), strategy: null });
  const clone = new CloneLatestMonthUseCase(unitOfWork, fixedClock("2026-12-16T15:00:00Z"));

  const result = await clone.execute();
  assert.ok(result.isRight());
  const copies = store.positions.filter((position) => position.monthId === result.value.monthId);
  assert.deepEqual(copies.map((position) => [position.assetId, position.openingQuantity?.toString(), position.totalBrl.toString()]), [["etf", "2", "180"]]);
  assert.equal(store.carried.length, 1);
  assert.ok(result.value.undoToken);

  const later = await clone.execute();
  assert.ok(later.isLeft());
  assert.match(later.value.message, /já é a do mês corrente/);

  const undone = await new UndoChangeUseCase(unitOfWork).execute(result.value.undoToken!);
  assert.ok(undone.isRight());
  assert.equal(undone.value.deleted, true);
  assert.equal(store.months.length, 1);
});
