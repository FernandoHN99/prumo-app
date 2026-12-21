import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { getIncomeLedger } from "@/modules/income/application/get-income-ledger";
import { exportIncomeBackup, IncomeBackupValidationError, restoreIncomeBackup } from "@/modules/income/application/income-backup";
import { createIncomeMonth, deleteIncomeMonth, IncomeEditError, undoIncomeChange, updateIncomeMonth, type IncomeMonthInput } from "@/modules/income/application/income-editing";
import { deleteStatement, saveStatement } from "@/modules/income/application/payslip-statements";
import type { PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Spec 131 no banco: só roda no schema descartável `teste`.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

const month = (overrides: Partial<IncomeMonthInput> = {}): IncomeMonthInput => ({
  month: "2026-09",
  values: { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null },
  payslips: [],
  entries: [],
  ...overrides,
});

const statement = (netCents: number, description = "Salário"): PayslipStatement => ({
  employer: "Empresa",
  reference: "09/2026",
  paymentDate: "2026-10-05",
  earningsCents: netCents + 100,
  deductionsCents: 100,
  netCents,
  sourceName: "holerite.pdf",
  lines: [
    { code: "1", description, quantity: "200", amountCents: netCents + 100, column: "EARNING" },
    { code: "2", description: "Pensão CPF 123.456.789-09", quantity: null, amountCents: 100, column: "DEDUCTION" },
  ],
});

const stored = async (userId: string) => (await as(userId, () => getIncomeLedger())).months.flatMap((entry) => entry.statements);

before(async () => {
  if (!isolated) return;
  for (const id of [owner, other]) {
    await prisma.user.create({ data: { id, name: "Teste 131", email: `s131-${id}@exemplo.test` } });
    await prisma.moduleGrant.create({ data: { userId: id, module: "INCOME" } });
  }
});

after(async () => {
  if (isolated) await prisma.user.deleteMany({ where: { id: { in: [owner, other] } } });
});

test("salvar o mês guarda o holerite; o mesmo substitui, outro soma e a remoção vale", { skip: !isolated }, async () => {
  const id = randomUUID();
  await as(owner, () => createIncomeMonth({ ...month({ statements: [statement(5000)] }), requestId: id }));
  let rows = await stored(owner);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].lines.map((line) => line.description), ["Salário", "Pensão CPF [CPF]"], "o CPF não é gravado");

  await as(owner, () => updateIncomeMonth(id, month({ statements: [statement(5000, "Salário base"), statement(700, "Férias")] })));
  rows = await stored(owner);
  assert.deepEqual(rows.map((row) => row.netCents).sort((a, b) => a! - b!), [700, 5000]);
  assert.equal(rows.find((row) => row.netCents === 5000)!.lines[0].description, "Salário base");

  // Salvar sem falar de holerite não mexe neles.
  await as(owner, () => updateIncomeMonth(id, month()));
  assert.equal((await stored(owner)).length, 2);

  await as(owner, () => updateIncomeMonth(id, month({ removeStatementIds: [rows[0].id] })));
  assert.equal((await stored(owner)).length, 1);
  assert.equal(await prisma.incomeStatementLine.count({ where: { userId: owner } }), 2);
});

test("o texto trocado pelo marcador não passa do limite que o backup confere", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const long = { ...statement(321), lines: [{ code: null, description: `${"x".repeat(113)} 1234-5`, quantity: null, amountCents: 321, column: "EARNING" as const }] };
  await as(owner, () => saveStatement("2026-09", long, requestId));
  const [line] = (await stored(owner)).find((row) => row.id === requestId)!.lines;
  assert.ok(line.description.length <= 120);
  assert.ok(!line.description.includes("1234-5"));
  await as(owner, () => deleteStatement(requestId));
});

test("excluir o mês leva o holerite e o desfazer devolve as linhas", { skip: !isolated }, async () => {
  const [entry] = (await as(owner, () => getIncomeLedger())).months;
  const { undoToken } = await as(owner, () => deleteIncomeMonth(entry.id));
  assert.equal(await prisma.incomeStatementLine.count({ where: { userId: owner } }), 0);

  await as(owner, () => undoIncomeChange(undoToken));
  assert.deepEqual((await as(owner, () => getIncomeLedger())).months[0].statements, entry.statements);
});

test("gravação avulsa (MCP): só em mês lançado, sem duplicar e só do dono", { skip: !isolated }, async () => {
  await assert.rejects(as(owner, () => saveStatement("2026-01", statement(1), randomUUID())), IncomeEditError);

  const requestId = randomUUID();
  const first = await as(owner, () => saveStatement("2026-09", statement(900), requestId));
  assert.deepEqual(first, { id: requestId, repeated: false, replaced: 0 });
  assert.equal((await as(owner, () => saveStatement("2026-09", statement(900), requestId))).repeated, true);

  await assert.rejects(as(other, () => deleteStatement(requestId)), IncomeEditError);
  await assert.rejects(as(other, () => saveStatement("2026-09", statement(900), randomUUID())), IncomeEditError);
  await as(owner, () => deleteStatement(requestId));
  assert.ok(!(await stored(owner)).some((row) => row.id === requestId));
});

test("backup v8: ida e volta exata, referência quebrada recusa e a versão 7 entra sem holerites", { skip: !isolated }, async () => {
  const exported = await as(owner, () => exportIncomeBackup());
  assert.equal(exported.version, 8);
  assert.equal(exported.tables.incomeStatements.length, 1);
  assert.equal(exported.tables.incomeStatementLines.length, 2);

  await as(owner, () => restoreIncomeBackup(exported));
  assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables, exported.tables);

  const broken = structuredClone(exported);
  broken.tables.incomeStatementLines[0].statementId = randomUUID();
  await assert.rejects(as(owner, () => restoreIncomeBackup(broken)), IncomeBackupValidationError);

  const old = structuredClone(exported) as unknown as { version: number; tables: Record<string, unknown> };
  old.version = 7;
  delete old.tables.incomeStatements;
  delete old.tables.incomeStatementLines;
  await as(owner, () => restoreIncomeBackup(old));
  assert.equal((await stored(owner)).length, 0);
});
