import assert from "node:assert/strict";
import { test } from "node:test";

import { CLT_FLOOR_RULE } from "@/modules/income/domain/overtime";
import { paymentCandidates, type KindHours, type WorkMonthForPayment } from "@/modules/income/domain/payslip-hours";
import { buildPaidHoursGrid, cellHours, distributedHours, gridAllocations, hasInvalidCell, openHours, overpaidHours, splitMonths } from "@/modules/income/ui/paid-hours";

// Spec 105: a grade "mês de trabalho × adicional" da aba Horas extras pagas do recebimento.
// Horas em centésimos (14 h = 1400); as células são o texto que o usuário digita.

const kinds = (fifty = 0, seventyFive = 0, hundred = 0): KindHours => ({ OVERTIME_50: fifty, OVERTIME_75: seventyFive, OVERTIME_100: hundred });
const workMonth = (month: string, weekday: number, payments: WorkMonthForPayment["payments"] = []): WorkMonthForPayment => ({
  month,
  payable: weekday,
  payableByCategory: { weekday, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 },
  rule: CLT_FLOOR_RULE,
  payments,
});

const months = [workMonth("2026-08", 1000), workMonth("2026-09", 1400, [{ paymentMonth: "2026-10", lines: [{ kind: "OVERTIME_50", hours: 900 }] }])];

test("a grade traz o que o recebimento já pagou", () => {
  const grid = buildPaidHoursGrid({ workMonths: months, paymentMonth: "2026-10" });

  assert.deepEqual(grid["2026-08"], { OVERTIME_50: "", OVERTIME_75: "", OVERTIME_100: "" });
  assert.deepEqual(grid["2026-09"], { OVERTIME_50: "9", OVERTIME_75: "", OVERTIME_100: "" });
});

test("sem nenhum mês declarado, não há grade", () => {
  assert.deepEqual(buildPaidHoursGrid({ workMonths: months, paymentMonth: "2026-07" }), {});
  assert.deepEqual(buildPaidHoursGrid({ workMonths: [], paymentMonth: "2026-10" }), {});
});

test("a tabela mostra à vista os meses com horas em aberto e põe os já pagos numa lista à parte", () => {
  const paid = [workMonth("2026-08", 1000, [{ paymentMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 1000 }] }]), workMonth("2026-09", 1400)];
  const candidates = paymentCandidates(paid, "2026-10");

  assert.deepEqual(candidates.map(openHours), [0, 1400]);
  const { open, paid: alreadyPaid } = splitMonths(candidates);
  assert.deepEqual([open.map((entry) => entry.month), alreadyPaid.map((entry) => entry.month)], [["2026-09"], ["2026-08"]]);
});

test("pago além do declarado conta o que outros recebimentos já pagaram e ignora texto inválido", () => {
  const [august] = paymentCandidates([workMonth("2026-08", 1000, [{ paymentMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 600 }] }])], "2026-10");

  assert.equal(overpaidHours(august, {}), 0);
  assert.equal(overpaidHours(august, { "2026-08": { OVERTIME_50: "4" } }), 0, "fecha exatamente o declarado");
  assert.equal(overpaidHours(august, { "2026-08": { OVERTIME_50: "5", OVERTIME_75: "1,5" } }), 250);
  assert.equal(overpaidHours(august, { "2026-08": { OVERTIME_50: "abc" } }), 0);
});

test("as células aceitam 9, 9,5 e 9:30; texto que não é hora é inválido e não entra na soma", () => {
  assert.equal(cellHours(undefined), 0);
  assert.equal(cellHours(""), 0);
  assert.equal(cellHours("9"), 900);
  assert.equal(cellHours("9,5"), 950);
  assert.equal(cellHours("9:30"), 950);
  assert.ok(Number.isNaN(cellHours("abc")));

  const candidates = paymentCandidates(months, "2026-10");
  const grid = { "2026-08": { OVERTIME_50: "2", OVERTIME_75: "abc" }, "2026-09": { OVERTIME_50: "1,5", OVERTIME_75: "0:30" } };
  assert.equal(hasInvalidCell(candidates, grid), true);
  assert.equal(hasInvalidCell(candidates, { "2026-08": { OVERTIME_50: "2" } }), false);
  assert.deepEqual(distributedHours(candidates, grid), kinds(350, 50));
});

test("o que a ação grava são só os meses e adicionais com algo digitado, com o texto como está", () => {
  const candidates = paymentCandidates(months, "2026-10");
  const allocations = gridAllocations(candidates, { "2026-08": { OVERTIME_50: "", OVERTIME_75: "" }, "2026-09": { OVERTIME_50: "9", OVERTIME_75: " ", OVERTIME_100: "1,5" } });

  assert.deepEqual(allocations, [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: "9" }, { kind: "OVERTIME_100", hours: "1,5" }] }]);
  assert.deepEqual(gridAllocations(candidates, {}), []);
});
