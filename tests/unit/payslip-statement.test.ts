import assert from "node:assert/strict";
import { test } from "node:test";

import { saveIncomeMonthSchema, toIncomeMonthInput } from "@/modules/income/application/income-input";
import { buildPayslipPreview, type PayslipExtraction } from "@/modules/income/domain/payslip-document";
import { sameStatement, statementMismatches, type PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Spec 131: o holerite transcrito linha a linha.

const line = (description: string, amount: string, column: "EARNING" | "DEDUCTION" | "INFORMATIVE") => ({ code: null, description, quantity: null, amount, column });

const extraction: PayslipExtraction = {
  employer: "EMPRESA EXEMPLO LTDA",
  reference: "31/outubro/2026",
  paymentDate: "03/11/2026",
  lines: [
    line("Salário Base", "10.000,00", "EARNING"),
    line("INSS", "800,00", "DEDUCTION"),
    line("Valor inventado", "123,45", "DEDUCTION"),
    line("Base IR", "9.200,00", "INFORMATIVE"),
  ],
  totals: { earnings: "10.000,00", deductions: "800,00", net: "9.999,99" },
};
const TEXT = "Salário Base 10.000,00\nINSS 800,00\nBase IR 9.200,00\nTOTAIS 10.000,00 800,00 9.200,00";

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

test("a transcrição guarda só o que está no texto do PDF, linhas e totais", () => {
  const { statement: result } = buildPayslipPreview(extraction, TEXT);

  assert.deepEqual(result.lines.map((item) => [item.description, item.amountCents, item.column]), [
    ["Salário Base", 1_000_000, "EARNING"],
    ["INSS", 80_000, "DEDUCTION"],
    ["Base IR", 920_000, "INFORMATIVE"],
  ]);
  assert.equal(result.paymentDate, "2026-11-03");
  assert.equal(result.earningsCents, 1_000_000);
  assert.equal(result.netCents, null, "o líquido que não está no texto fica de fora");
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
