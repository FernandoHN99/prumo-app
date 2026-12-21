import assert from "node:assert/strict";
import { test } from "node:test";

import { contactName } from "@/modules/family-expenses/domain/family-rules";
import { assertMedicationName, assertTakenAt } from "@/modules/health/domain/health-rules";
import { assertIncomeMonth, assertPayslipHours, monthTaken } from "@/modules/income/domain/income-edit-rules";
import { assertOvertimeEntry, periodProblem, ruleProblem } from "@/modules/income/domain/overtime-edit-rules";

// Spec 142, F5: as regras puras que saíram das gravações de cada área.

test("Gastos familiares: o nome da pessoa tem espaços simples e chave sem caixa nem acento", () => {
  assert.deepEqual(contactName("  João   da  Silva "), { name: "João da Silva", normalizedName: contactName("joao da silva").normalizedName });
});

test("Saúde: nome do remédio e dose no futuro", () => {
  assert.equal(assertMedicationName("  Dipirona  "), "Dipirona");
  assert.throws(() => assertMedicationName("   "), /de 1 a/);
  const now = new Date("2026-12-16T15:00:00Z");
  assert.doesNotThrow(() => assertTakenAt(new Date("2026-12-16T15:04:00Z"), now));
  assert.throws(() => assertTakenAt(new Date("2026-12-16T15:06:00Z"), now), /futuro/);
  assert.throws(() => assertTakenAt(new Date("1999-12-31T00:00:00Z"), now), /2000/);
});

test("Renda: holerite fora do mês, horas pagas repetidas ou de mês posterior", () => {
  const payslip = { kind: "SALARY" as const, label: null, employer: "Empresa", startsOn: "2026-11-01", endsOn: "2026-11-30", grossCents: 100_000, netCents: 80_000, prorated: false, taxable: true };
  const values = { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null };
  assert.doesNotThrow(() => assertIncomeMonth({ month: "2026-11", values, payslips: [payslip] }));
  assert.throws(() => assertIncomeMonth({ month: "2026-12", values, payslips: [payslip] }));
  assert.match(monthTaken("2026-11"), /já está lançado/);

  const lines = [{ kind: "OVERTIME_50" as const, hours: 300 }];
  assert.throws(() => assertPayslipHours({ paymentMonth: "2026-11", allocations: [{ workMonth: "2026-10", lines }, { workMonth: "2026-10", lines }], hourRecords: [] }), /uma vez/);
  assert.throws(() => assertPayslipHours({ paymentMonth: "2026-11", allocations: [{ workMonth: "2026-12", lines }], hourRecords: [] }), /posterior/);
  assert.doesNotThrow(() => assertPayslipHours({ paymentMonth: "2026-11", allocations: [{ workMonth: "2026-10", lines }], hourRecords: [] }));
});

test("Horas extras: período da folha e versões da regra", () => {
  assert.equal(periodProblem("2026-11", "2026-10-21", "2026-11-20"), null);
  assert.match(periodProblem("2026-11", "2026-09-01", "2026-11-20") ?? "", /45 dias/);
  assert.match(periodProblem("2026-11", "2026-10-21", "2026-10-31") ?? "", /mês da competência/);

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
    note: null,
  };
  assert.equal(ruleProblem([rule]), null);
  assert.match(ruleProblem([rule, rule]) ?? "", /mesmo mês/);
  assert.match(ruleProblem([{ ...rule, weekdayPercent: 400 }]) ?? "", /300%/);

  const totals = { weekday: 300, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 };
  assert.throws(
    () => assertOvertimeEntry({ requestId: "r", attached: false, month: "2026-11", startsOn: "2026-10-21", endsOn: "2026-11-20", totals, compensated: -1, note: null, dayTypes: [] }),
    /compensadas/,
  );
});
