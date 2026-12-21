import assert from "node:assert/strict";
import { test } from "node:test";

import { CLT_FLOOR_RULE } from "@/modules/income/domain/overtime";
import {
  expectedByKind,
  paymentCandidates,
  registeredPayments,
  type KindHours,
  type WorkMonthForPayment,
  unassignedPayslipHours,
} from "@/modules/income/domain/payslip-hours";

// Specs 101 e 105: as horas que um holerite pagou, por mês de trabalho. Horas em centésimos (14 h = 1400).

const kinds = (fifty = 0, seventyFive = 0, hundred = 0): KindHours => ({ OVERTIME_50: fifty, OVERTIME_75: seventyFive, OVERTIME_100: hundred });

test("as horas a pagar por adicional saem da regra do mês, e faixas de outro percentual ficam fora", () => {
  const payable = { weekday: 500, weekdayBeyond: 300, saturday: 200, sunday: 1000, holiday: 0 };

  assert.deepEqual(expectedByKind(payable, CLT_FLOOR_RULE), kinds(1000, 0, 1000));
  assert.deepEqual(expectedByKind(payable, { ...CLT_FLOOR_RULE, weekdayPercent: 75, weekdayBeyondPercent: 75 }), kinds(200, 800, 1000));
  assert.deepEqual(expectedByKind(payable, { ...CLT_FLOOR_RULE, weekdayPercent: 60 }), kinds(500, 0, 1000));
});

const NO_HOURS = { weekday: 0, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 };
const workMonth = (name: string, weekday: number, payments: WorkMonthForPayment["payments"] = []): WorkMonthForPayment => ({
  month: name,
  payable: weekday,
  payableByCategory: { ...NO_HOURS, weekday },
  rule: CLT_FLOOR_RULE,
  payments,
});

test("os candidatos do recebimento são os meses declarados até ele, sem contar o que ele mesmo já pagou", () => {
  const months = [
    workMonth("2026-08", 1000),
    workMonth("2026-09", 1400, [{ paymentMonth: "2026-10", lines: [{ kind: "OVERTIME_50", hours: 600 }] }, { paymentMonth: "2026-11", lines: [{ kind: "OVERTIME_50", hours: 200 }] }]),
    workMonth("2026-12", 500),
  ];

  // No recebimento de outubro: o mês dele entra, os posteriores não, e o pago por outubro volta a ficar em aberto.
  const october = paymentCandidates(months, "2026-10");
  assert.deepEqual(october.map((entry) => entry.month), ["2026-08", "2026-09"]);
  assert.deepEqual(october[1], { month: "2026-09", expected: kinds(1400), paid: kinds(200), payable: 1400 });

  // O mês do próprio recebimento pode ser declarado e pago nele (o PDF não diz de qual mês as horas são).
  assert.deepEqual(paymentCandidates(months, "2026-12").map((entry) => entry.month), ["2026-08", "2026-09", "2026-12"]);
  assert.deepEqual(paymentCandidates(months, "2026-07"), []);
});

test("o que o recebimento já pagou aparece por mês de trabalho, somando mais de uma linha dele", () => {
  const months = [
    workMonth("2026-08", 1000),
    workMonth("2026-09", 1400, [
      { paymentMonth: "2026-10", lines: [{ kind: "OVERTIME_50", hours: 600 }, { kind: "OVERTIME_75", hours: 100 }] },
      { paymentMonth: "2026-10", lines: [{ kind: "OVERTIME_50", hours: 50 }] },
      { paymentMonth: "2026-11", lines: [{ kind: "OVERTIME_50", hours: 200 }] },
    ]),
  ];

  const registered = registeredPayments(months, "2026-10");
  assert.deepEqual([...registered.keys()], ["2026-09"]);
  assert.deepEqual(registered.get("2026-09"), kinds(650, 100));
  assert.equal(registeredPayments(months, "2026-12").size, 0);
});

test("o que o holerite pagou e não está em mês nenhum aparece por holerite e adicional (spec 129)", () => {
  const workMonths = [
    { month: "2026-09", payments: [{ paymentMonth: "2026-10", lines: [{ kind: "OVERTIME_75" as const, hours: 1400 }] }] },
    { month: "2026-03", payments: [{ paymentMonth: "2026-10", lines: [{ kind: "OVERTIME_50" as const, hours: 6200 }] }] },
  ];
  const recorded = {
    "2026-10": { OVERTIME_50: 6900, OVERTIME_75: 1400, OVERTIME_100: 0 },
    // Antes do primeiro mês declarado: histórico, não é cobrado.
    "2026-01": { OVERTIME_50: 500, OVERTIME_75: 0, OVERTIME_100: 0 },
  };

  assert.deepEqual(unassignedPayslipHours(recorded, workMonths), [
    { paymentMonth: "2026-10", byKind: { OVERTIME_50: 700, OVERTIME_75: 0, OVERTIME_100: 0 }, total: 700 },
  ]);
  assert.deepEqual(unassignedPayslipHours(recorded, []), []);
  // O holerite do primeiro mês lançado paga o mês anterior, que é histórico: não avisa.
  const first = [...workMonths.map((entry) => entry.month)].sort()[0];
  assert.deepEqual(unassignedPayslipHours({ [first]: { OVERTIME_50: 500, OVERTIME_75: 0, OVERTIME_100: 0 } }, workMonths), []);
});
