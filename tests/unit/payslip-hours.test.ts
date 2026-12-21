import assert from "node:assert/strict";
import { test } from "node:test";

import { CLT_FLOOR_RULE } from "@/modules/income/domain/overtime";
import type { OvertimeLine } from "@/modules/income/domain/payslip-document";
import {
  allocatePayslipHours,
  emptyKindHours,
  expectedByKind,
  kindTotal,
  mergeHourRecords,
  paymentCandidates,
  payslipHourRecords,
  payslipHoursByKind,
  registeredPayments,
  type AllocationMonth,
  type KindHours,
  type WorkMonthForPayment,
  unassignedPayslipHours,
} from "@/modules/income/domain/payslip-hours";

// Spec 101: em que meses de trabalho entram as horas que um holerite pagou. Horas em centésimos (14 h = 1400).

const kinds = (fifty = 0, seventyFive = 0, hundred = 0): KindHours => ({ OVERTIME_50: fifty, OVERTIME_75: seventyFive, OVERTIME_100: hundred });
const month = (name: string, payable: number, expected: KindHours, paid: KindHours = emptyKindHours()): AllocationMonth => ({ month: name, expected, paid, payable });
const hoursOf = (allocations: { month: string; hours: KindHours }[]) => allocations.map((entry) => [entry.month, entry.hours.OVERTIME_50, entry.hours.OVERTIME_75, entry.hours.OVERTIME_100]);

test("o holerite que paga as horas do mês anterior as põe nele, no adicional que pagou", () => {
  const result = allocatePayslipHours({ paymentMonth: "2026-10", hours: kinds(1400), months: [month("2026-09", 1400, kinds(1400))] });

  assert.deepEqual(hoursOf(result.allocations), [["2026-09", 1400, 0, 0]]);
  assert.deepEqual(result.unassigned, kinds());
});

test("o caso de outubro/26: 14 h a 75% são as do mês anterior, e as 69 h a 50% regularizam os meses mais antigos", () => {
  const months = [
    month("2026-03", 2800, kinds(2800)),
    month("2026-04", 1600, kinds(1600)),
    month("2026-07", 800, kinds(800)),
    month("2026-09", 1400, kinds(1400)),
    month("2026-10", 2000, kinds(2000)),
  ];
  const result = allocatePayslipHours({ paymentMonth: "2026-10", hours: kinds(6900, 1400), months });

  // Setembro recebe as 14 h a 75% (um adicional que paga exatamente as horas dele); os meses atrasados, a 50%.
  assert.deepEqual(hoursOf(result.allocations), [
    ["2026-03", 2800, 0, 0],
    ["2026-04", 1600, 0, 0],
    ["2026-07", 800, 0, 0],
    ["2026-09", 0, 1400, 0],
  ]);
  // Outubro não entra (é o mês do próprio holerite), e as horas que nenhum mês pede ficam sem mês.
  assert.deepEqual(result.unassigned, kinds(1700));
});

test("o que outros holerites já pagaram reduz as horas em aberto do mês", () => {
  const result = allocatePayslipHours({
    paymentMonth: "2026-08",
    hours: kinds(3000),
    months: [month("2026-07", 2000, kinds(2000), kinds(1200)), month("2026-06", 500, kinds(500))],
  });

  assert.deepEqual(hoursOf(result.allocations), [["2026-06", 500, 0, 0], ["2026-07", 800, 0, 0]]);
  assert.deepEqual(result.unassigned, kinds(1700));
});

test("adicional diferente do esperado: o que sobra vai para um mês com horas em aberto, no adicional pago", () => {
  const result = allocatePayslipHours({ paymentMonth: "2026-08", hours: kinds(0, 0, 600), months: [month("2026-05", 900, kinds(900)), month("2026-07", 1100, kinds(1100))] });

  // Nenhum mês esperava 100%, e as 6 h não igualam as horas em aberto do mês anterior: ele, o esperado, as recebe primeiro.
  assert.deepEqual(hoursOf(result.allocations), [["2026-07", 0, 0, 600]]);

  // Sem horas em aberto no mês esperado, o que sobra vai para o mais antigo que ainda tem.
  const older = allocatePayslipHours({ paymentMonth: "2026-08", hours: kinds(0, 0, 600), months: [month("2026-05", 900, kinds(900)), month("2026-07", 1100, kinds(1100), kinds(1100))] });
  assert.deepEqual(hoursOf(older.allocations), [["2026-05", 0, 0, 600]]);
  assert.deepEqual(result.unassigned, kinds());
});

test("só entram meses de trabalho anteriores ao do holerite, e tudo que não cabe fica sem mês", () => {
  const result = allocatePayslipHours({
    paymentMonth: "2026-03",
    hours: kinds(900, 0, 100),
    months: [month("2026-03", 5000, kinds(5000)), month("2026-04", 5000, kinds(5000)), month("2026-02", 700, kinds(600, 0, 100))],
  });

  assert.deepEqual(hoursOf(result.allocations), [["2026-02", 600, 0, 100]]);
  assert.deepEqual(result.unassigned, kinds(300));
  assert.equal(allocatePayslipHours({ paymentMonth: "2026-01", hours: kinds(100), months: [] }).allocations.length, 0);
});

test("a soma distribuída mais a que sobra sempre dá o total do holerite", () => {
  const hours = kinds(2500, 700, 300);
  const result = allocatePayslipHours({
    paymentMonth: "2026-09",
    hours,
    months: [month("2026-06", 800, kinds(400, 0, 400)), month("2026-07", 1200, kinds(1200)), month("2026-08", 1500, kinds(900, 600))],
  });

  const distributed = result.allocations.reduce((sum, entry) => sum + kindTotal(entry.hours), 0);
  assert.equal(distributed + kindTotal(result.unassigned), kindTotal(hours));
  for (const entry of result.allocations) {
    const source = [month("2026-06", 800, kinds()), month("2026-07", 1200, kinds()), month("2026-08", 1500, kinds())].find((item) => item.month === entry.month)!;
    assert.ok(kindTotal(entry.hours) <= source.payable, `${entry.month} não passa das horas a pagar`);
  }
});

test("as horas a pagar por adicional saem da regra do mês, e faixas de outro percentual ficam fora", () => {
  const payable = { weekday: 500, weekdayBeyond: 300, saturday: 200, sunday: 1000, holiday: 0 };

  assert.deepEqual(expectedByKind(payable, CLT_FLOOR_RULE), kinds(1000, 0, 1000));
  assert.deepEqual(expectedByKind(payable, { ...CLT_FLOOR_RULE, weekdayPercent: 75, weekdayBeyondPercent: 75 }), kinds(200, 800, 1000));
  assert.deepEqual(expectedByKind(payable, { ...CLT_FLOOR_RULE, weekdayPercent: 60 }), kinds(500, 0, 1000));
});

const line = (percent: OvertimeLine["percent"], hours: number, amountCents: number, description = "Horas Extras"): OvertimeLine => ({ description, hours, amountCents, labelPercent: percent, percent });

test("horas do holerite por adicional, com as linhas de adicional desconhecido à parte", () => {
  const result = payslipHoursByKind([line(75, 1400, 122422), line(50, 6900, 517169), line(50, 100, 7495), line(null, 500, 1000, "Hora especial")]);

  assert.deepEqual(result.byKind, kinds(7000, 1400));
  assert.deepEqual(result.unknown.map((entry) => entry.description), ["Hora especial"]);
});

test("a transcrição das horas do holerite: normais e extras por adicional, com o valor sem o DSR", () => {
  const records = payslipHourRecords({
    normal: { hours: 20000, amountCents: 999360, hourlyCents: 4996.8 },
    overtime: [line(75, 1400, 122422), line(50, 6900, 517169), line(50, 100, 7495), line(null, 500, 1000)],
    dsrCents: 122999,
  });

  assert.deepEqual(records, [
    { kind: "NORMAL", hours: 20000, amountCents: 999360 },
    { kind: "OVERTIME_50", hours: 7000, amountCents: 524664 },
    { kind: "OVERTIME_75", hours: 1400, amountCents: 122422 },
  ]);
  assert.deepEqual(payslipHourRecords({ normal: null, overtime: [], dsrCents: 0 }), []);
});

// Spec 105: o recebimento escolhe, na própria tela, de que meses declarados as horas são.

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

test("a transcrição de dois holerites do mesmo mês soma as extras e mantém as horas normais do primeiro", () => {
  const merged = mergeHourRecords(
    [{ kind: "NORMAL", hours: 20000, amountCents: 999360 }, { kind: "OVERTIME_50", hours: 1000, amountCents: 74952 }],
    [{ kind: "NORMAL", hours: 3000, amountCents: 149904 }, { kind: "OVERTIME_50", hours: 400, amountCents: 29981 }, { kind: "OVERTIME_75", hours: 200, amountCents: 17505 }],
  );

  assert.deepEqual(
    merged.map((record) => [record.kind, record.hours, record.amountCents]),
    [["NORMAL", 20000, 999360], ["OVERTIME_50", 1400, 104933], ["OVERTIME_75", 200, 17505]],
  );
  assert.deepEqual(mergeHourRecords([], [{ kind: "NORMAL", hours: 100, amountCents: 1 }]), [{ kind: "NORMAL", hours: 100, amountCents: 1 }]);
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
