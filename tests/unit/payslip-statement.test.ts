import assert from "node:assert/strict";
import { test } from "node:test";

import { saveIncomeMonthSchema, toIncomeMonthInput } from "@/modules/income/application/income-input";
import { sameStatement, statementMismatches, type PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Spec 131: o holerite transcrito linha a linha.

const statement = (overrides: Partial<PayslipStatement> = {}): PayslipStatement => ({
  employer: "Empresa",
  reference: null,
  paymentDate: null,
  earningsCents: 1_000_000,
  deductionsCents: 80_000,
  netCents: 920_000,
  sourceName: null,
  lines: [
    { code: null, description: "Salário", quantity: null, amountCents: 1_000_000, column: "EARNING" },
    { code: null, description: "INSS", quantity: null, amountCents: 80_000, column: "DEDUCTION" },
  ],
  ...overrides,
});

test("o mesmo holerite: os mesmos totais e os mesmos valores de proventos e descontos", () => {
  const informative = { code: null, description: "Base", quantity: null, amountCents: 1, column: "INFORMATIVE" as const };
  assert.ok(sameStatement(statement(), statement({ employer: "Outro nome", lines: [...statement().lines, informative] })));
  assert.ok(!sameStatement(statement(), statement({ lines: statement().lines.slice(1) })), "mesmos totais, linhas diferentes");
  assert.ok(!sameStatement(statement(), statement({ netCents: 1 })));

  const bare = { earningsCents: null, deductionsCents: null, netCents: null };
  assert.ok(sameStatement(statement(bare), statement({ ...bare, lines: [...statement().lines].reverse() })));
  assert.ok(!sameStatement(statement(bare), statement({ ...bare, lines: statement().lines.slice(1) })));
  assert.ok(!sameStatement(statement(bare), statement()));
});

test("avisa quando as linhas não fecham com os totais", () => {
  assert.deepEqual(statementMismatches(statement()), []);
  assert.equal(statementMismatches(statement({ earningsCents: 5 })).length, 2);
});

test("a gravação do mês aceita o holerite como texto e recusa sem linhas", () => {
  const base = { month: "2026-10", cardSpend: "", pixSpend: "", mealVoucherSpend: "", payslips: [], entries: [], overtime: null, documentIds: [], removeDocumentIds: [], requestId: "11111111-1111-4111-8111-111111111111" };
  const parsed = saveIncomeMonthSchema.parse({ ...base, statements: [{ netTotal: "9.200,00", lines: [{ description: " INSS ", amount: "800,00", column: "DEDUCTION" }] }] });
  const [saved] = toIncomeMonthInput(parsed).statements!;

  assert.equal(saved.netCents, 920_000);
  assert.equal(saved.earningsCents, null);
  assert.deepEqual(saved.lines, [{ code: null, description: "INSS", quantity: null, amountCents: 80_000, column: "DEDUCTION" }]);
  assert.ok(!saveIncomeMonthSchema.safeParse({ ...base, statements: [{ lines: [] }] }).success);
});
