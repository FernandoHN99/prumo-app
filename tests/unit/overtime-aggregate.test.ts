import assert from "node:assert/strict";
import { test } from "node:test";

import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { OvertimeMonth } from "@/modules/income/domain/entities/overtime-month";
import { OvertimePayment } from "@/modules/income/domain/entities/overtime-payment";
import type { EntryInput } from "@/modules/income/domain/overtime-edit-rules";
import { makeInMemoryOvertime } from "../support/in-memory/overtime";

// Spec 142, F7: o mês das horas extras como agregado, e o caso de uso sobre o repositório em memória.

const totals = { weekday: 600, weekdayBeyond: 0, saturday: 200, sunday: 0, holiday: 0 };
const declaration = { month: "2026-11", startsOn: "2026-10-21", endsOn: "2026-11-20", totals, compensated: 0, note: null };

test("agregado: segue a folha enquanto as horas batem; muda para à mão quando o usuário as troca", () => {
  const month = OvertimeMonth.declare(declaration);
  assert.equal(month.source, "MANUAL");

  const sheet = { ...totals, shortfall: 150 };
  month.update(declaration, sheet);
  assert.equal(month.source, "IMPORT");
  assert.equal(month.totals.shortfall, 150);

  month.update({ ...declaration, totals: { ...totals, weekday: 700 } }, sheet);
  assert.equal(month.source, "MANUAL");
  assert.equal(month.totals.shortfall, 150);
});

test("agregado: compensadas não passam das horas extras", () => {
  assert.throws(() => OvertimeMonth.declare({ ...declaration, compensated: 900 }), /compensadas/);
});

test("agregado: pagamentos sem horas saem e os existentes guardam a data de criação", () => {
  const createdAt = new Date("2026-12-01T10:00:00Z");
  const stored = OvertimePayment.create(
    { paymentMonth: "2026-12", hours: { OVERTIME_50: 300, OVERTIME_75: 0, OVERTIME_100: 0 }, note: null, createdAt },
    new UniqueEntityId("p-1"),
  );
  const month = OvertimeMonth.create({ ...declaration, source: "MANUAL", totals: { ...totals, shortfall: 0 }, payments: [stored] });
  assert.equal(month.paymentsChanged, false);

  month.replacePayments([
    OvertimePayment.fromLines({ paymentMonth: "2027-01", lines: [{ kind: "OVERTIME_50", hours: 300 }], note: null }, new UniqueEntityId("p-1")),
    OvertimePayment.fromLines({ paymentMonth: "2027-01", lines: [], note: null }),
  ]);
  assert.equal(month.paymentsChanged, true);
  assert.equal(month.payments.length, 1);
  assert.equal(month.payments[0].paymentMonth, "2027-01");
  assert.equal(month.payments[0].createdAt, createdAt);
});

const entry = (overrides: Partial<EntryInput> = {}): EntryInput => ({
  requestId: "m-1",
  attached: false,
  month: "2026-11",
  startsOn: "2026-10-21",
  endsOn: "2026-11-20",
  totals,
  compensated: 0,
  note: "  plantão   do fim de semana ",
  dayTypes: [],
  ...overrides,
});

test("caso de uso: declara o mês com o id do pedido e recusa outro mês igual", async () => {
  const { repository, editing } = makeInMemoryOvertime();
  const created = await editing.saveEntry(entry({ payments: [{ paymentMonth: "2026-12", lines: [{ kind: "OVERTIME_50", hours: 300 }], note: null }] }));
  assert.ok(created.isRight());
  assert.equal(repository.items.length, 1);
  assert.equal(repository.items[0].id.toString(), "m-1");
  assert.equal(repository.items[0].note, "plantão do fim de semana");
  assert.equal(repository.items[0].payments.length, 1);

  const again = await editing.saveEntry(entry({ requestId: "m-2" }));
  assert.ok(again.isLeft());
  assert.match(again.value.message, /já tem horas extras/);
});

test("caso de uso: pagamento de outro mês é recusado; excluir tem desfazer", async () => {
  const { repository, editing } = makeInMemoryOvertime();
  await editing.saveEntry(entry());

  const foreign = await editing.saveEntry(entry({ id: "m-1", payments: [{ id: "x", paymentMonth: "2026-12", lines: [{ kind: "OVERTIME_50", hours: 100 }], note: null }] }));
  assert.ok(foreign.isLeft());
  assert.match(foreign.value.message, /Pagamento não encontrado/);

  const deleted = await editing.deleteMonth("m-1");
  assert.ok(deleted.isRight());
  assert.equal(repository.items.length, 0);
  assert.ok((await editing.undo(deleted.value.undoToken)).isRight());
  assert.equal(repository.items.length, 1);
});

test("caso de uso: regras recusadas não gravam; aceitas recalculam os importados", async () => {
  const { repository, editing } = makeInMemoryOvertime();
  const rule = {
    effectiveFrom: "2026-01",
    dailyHours: 800,
    weekdayPercent: 50,
    weekdayBeyondPercent: 75,
    saturdayPercent: 50,
    sundayPercent: 100,
    holidayPercent: 100,
    usualDailyLimit: 200,
    exceptionalDailyLimit: 400,
    netShortfall: false,
    note: " nova  regra ",
  };
  assert.ok((await editing.saveRules([rule, rule])).isLeft());
  assert.equal(repository.recomputed, 0);

  assert.ok((await editing.saveRules([rule])).isRight());
  assert.equal(repository.savedRules[0].note, "nova regra");
  assert.equal(repository.recomputed, 1);
});

test("caso de uso: trocar o tipo de um dia refaz as horas pela folha e guarda o resto do mês", async () => {
  const { repository, editing } = makeInMemoryOvertime();
  await editing.saveEntry(entry({ compensated: 100, payments: [{ paymentMonth: "2026-12", lines: [{ kind: "OVERTIME_50", hours: 300 }], note: null }] }));
  // Uma quarta com 10 h e um sábado com 4 h, na jornada de 8 h.
  repository.sheetDays.set("m-1", [
    { id: "d-1", date: "2026-11-04", hours: 1000, dayType: "WORKDAY", manualType: false },
    { id: "d-2", date: "2026-11-07", hours: 400, dayType: "SATURDAY", manualType: false },
  ]);

  assert.ok((await editing.changeDayTypes("m-1", [{ dayId: "d-1", dayType: "HOLIDAY" }])).isRight());
  const month = repository.items[0];
  assert.deepEqual([month.totals.weekday, month.totals.holiday, month.totals.saturday], [0, 1000, 400]);
  assert.equal(month.source, "IMPORT", "as horas voltam a seguir a folha");
  assert.deepEqual([month.compensated, month.note, month.payments.length], [100, "plantão do fim de semana", 1]);
  assert.equal(repository.sheetDays.get("m-1")![0].manualType, true);

  // Repetir o tipo que o dia já tem não troca as horas digitadas à mão pelas da folha.
  assert.ok((await editing.saveEntry(entry({ id: "m-1", totals: { ...month.totals, holiday: 700 }, payments: undefined }))).isRight());
  assert.match(((await editing.changeDayTypes("m-1", [{ dayId: "d-1", dayType: "HOLIDAY" }])).value as Error).message, /nada mudou/);
  assert.equal(repository.items[0].totals.holiday, 700);

  // Voltar ao tipo do calendário desfaz a marca de escolhido à mão.
  assert.ok((await editing.changeDayTypes("m-1", [{ dayId: "d-1", dayType: "WORKDAY" }])).isRight());
  assert.equal(repository.items[0].totals.weekday, 200);
  assert.equal(repository.sheetDays.get("m-1")![0].manualType, false);

  assert.match(((await editing.changeDayTypes("m-1", [{ dayId: "outro", dayType: "SUNDAY" }])).value as Error).message, /Dia não encontrado/);
  assert.match(((await editing.changeDayTypes("nenhum", [{ dayId: "d-1", dayType: "SUNDAY" }])).value as Error).message, /Mês não encontrado/);
});
