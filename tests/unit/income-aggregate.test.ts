import assert from "node:assert/strict";
import { test } from "node:test";

import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { IncomeMonth } from "@/modules/income/domain/entities/income-month";
import { cleanStatement } from "@/modules/income/domain/payslip-statement";

// Spec 142, F7: o mês de Renda como agregado com holerites e entradas.

const values = { cardSpendCents: 120_000, pixSpendCents: null, mealVoucherSpendCents: null };
const payslip = {
  kind: "SALARY" as const,
  label: "  ",
  employer: "  ACME   Ltda ",
  startsOn: "2026-11-01",
  endsOn: "2026-11-30",
  grossCents: 1_000_000,
  netCents: 800_000,
  prorated: false,
  taxable: true,
};

test("abrir o mês normaliza os holerites e ordena as entradas pela digitação", () => {
  const now = new Date("2026-12-21T12:00:00.000Z");
  const month = IncomeMonth.open(
    {
      month: "2026-11",
      values,
      payslips: [payslip],
      entries: [
        { kind: "OTHER", label: "  freela   site ", amountCents: 50_000 },
        { kind: "OTHER", label: "presente", amountCents: 10_000 },
      ],
    },
    new UniqueEntityId("m-1"),
    now,
  );

  assert.equal(month.payslips[0].employer, "ACME Ltda");
  assert.equal(month.payslips[0].label, null);
  assert.deepEqual(month.entries.map((entry) => entry.label), ["freela site", "presente"]);
  assert.equal(month.entries[1].createdAt.getTime() - month.entries[0].createdAt.getTime(), 1);
  assert.equal(month.payslipsChanged, true);
  assert.equal(month.movedFrom, null);
});

test("trocar a competência de um mês gravado avisa de onde ele saiu; sem entradas novas, elas ficam", () => {
  const month = IncomeMonth.restore({ month: "2026-11", values, payslips: [], entries: [] }, new UniqueEntityId("m-1"));
  assert.equal(month.payslipsChanged, false);

  month.change("2026-12", values);
  assert.equal(month.movedFrom, "2026-11");
  assert.equal(month.entriesChanged, false);

  month.change("2026-11", values);
  assert.equal(month.movedFrom, null);
});

test("holerite transcrito sai sem CPF e dentro dos limites", () => {
  const cleaned = cleanStatement({
    employer: "ACME   Ltda",
    reference: null,
    paymentDate: null,
    earningsCents: null,
    deductionsCents: null,
    netCents: null,
    sourceName: null,
    lines: [{ code: null, description: "Titular 123.456.789-00", quantity: null, amountCents: 100, column: "EARNING" }],
  });
  assert.equal(cleaned.employer, "ACME Ltda");
  assert.equal(cleaned.lines[0].description, "Titular [CPF]");
});
