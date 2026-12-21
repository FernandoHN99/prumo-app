import assert from "node:assert/strict";
import { test } from "node:test";

import { upgradeLegacyIncomeTables, LegacyBackupConversionError } from "@/modules/income/domain/income-backup-legacy";
import { convertLegacyMonth, legacyNetCarrier, LEGACY_NET_ENTRY_LABEL, type LegacyPayslip } from "@/modules/income/domain/income-legacy";

// Spec 107: a conversão do modelo antigo (líquido e VA/VR no mês) para o atual (líquido no holerite, VA/VR numa
// entrada). A migração em SQL e a restauração dos backups das versões 1 a 6 seguem esta mesma regra.

const payslip = (id: string, kind: LegacyPayslip["kind"], grossCents: number, createdAt = 0): LegacyPayslip => ({ id, kind, grossCents, createdAt });

test("o líquido do mês vai para o holerite de Salário; depois o de maior bruto, depois o mais antigo", () => {
  assert.equal(legacyNetCarrier([]), null);
  assert.equal(legacyNetCarrier([payslip("a", "SALARY", 100)])?.id, "a");
  // Salário vence mesmo com o bruto menor que o do 13º.
  assert.equal(legacyNetCarrier([payslip("13", "THIRTEENTH", 2000), payslip("sal", "SALARY", 1000)])?.id, "sal");
  // Entre dois salários, o de maior bruto.
  assert.equal(legacyNetCarrier([payslip("a", "SALARY", 500), payslip("b", "SALARY", 900)])?.id, "b");
  // Empate: o mais antigo, e por fim o menor id, qualquer que seja a ordem de entrada.
  assert.equal(legacyNetCarrier([payslip("b", "SALARY", 500, 2), payslip("a", "SALARY", 500, 1)])?.id, "a");
  assert.equal(legacyNetCarrier([payslip("b", "SALARY", 500, 1), payslip("a", "SALARY", 500, 1)])?.id, "a");
  // Sem Salário, o de maior bruto (férias e PLR, por exemplo).
  assert.equal(legacyNetCarrier([payslip("v", "VACATION", 300), payslip("p", "PROFIT_SHARING", 800)])?.id, "p");
});

test("converter um mês preserva o total: líquido num holerite, VA/VR numa entrada", () => {
  const single = convertLegacyMonth({ netCents: 700010, mealVoucherCents: 50005, payslips: [payslip("a", "SALARY", 900000)] });
  assert.deepEqual([...single.netByPayslip], [["a", 700010]]);
  assert.deepEqual(single.entries, [{ kind: "MEAL_VOUCHER", label: null, amountCents: 50005 }]);
  assert.equal(single.splitAmongPayslips, false);

  const several = convertLegacyMonth({ netCents: 1200000, mealVoucherCents: null, payslips: [payslip("13", "THIRTEENTH", 2000000), payslip("sal", "SALARY", 1000000)] });
  assert.deepEqual([...several.netByPayslip].sort(), [["13", 0], ["sal", 1200000]]);
  assert.deepEqual(several.entries, []);
  assert.equal(several.splitAmongPayslips, true);

  // Líquido nulo vale zero; VA/VR zero não gera entrada.
  const empty = convertLegacyMonth({ netCents: null, mealVoucherCents: 0, payslips: [payslip("a", "SALARY", 1)] });
  assert.deepEqual([...empty.netByPayslip], [["a", 0]]);
  assert.deepEqual(empty.entries, []);

  // Sem holerite e com líquido, nasce uma entrada "Outro"; o VA/VR vem depois dela.
  const bare = convertLegacyMonth({ netCents: 300033, mealVoucherCents: 20000, payslips: [] });
  assert.deepEqual(bare.entries, [
    { kind: "OTHER", label: LEGACY_NET_ENTRY_LABEL, amountCents: 300033 },
    { kind: "MEAL_VOUCHER", label: null, amountCents: 20000 },
  ]);
  assert.equal(convertLegacyMonth({ netCents: 0, mealVoucherCents: null, payslips: [] }).entries.length, 0);
});

const MONTH_A = "11111111-1111-4111-8111-111111111111";
const MONTH_B = "22222222-2222-4222-8222-222222222222";

function legacyFile() {
  return {
    incomeMonths: [
      { id: MONTH_A, month: "2026-06-01", netIncome: "12000.00", mealVoucher: "1100.00", cardSpend: null, createdAt: "2026-06-30T10:00:00.000Z", updatedAt: "2026-06-30T10:00:00.000Z" },
      { id: MONTH_B, month: "2026-07-01", netIncome: "3000.33", mealVoucher: null, cardSpend: null, createdAt: "2026-07-31T10:00:00.000Z", updatedAt: "2026-07-31T10:00:00.000Z" },
    ],
    incomePayslips: [
      { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", incomeMonthId: MONTH_A, kind: "THIRTEENTH", grossSalary: "20000.00", createdAt: "2026-06-30T10:00:00.000Z" },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", incomeMonthId: MONTH_A, kind: "SALARY", grossSalary: "10000.00", createdAt: "2026-06-30T10:00:00.000Z" },
    ],
  };
}

test("o backup antigo vira o formato novo: líquido no holerite, VA/VR e líquido sem holerite em entradas", () => {
  const { tables, splitMonths } = upgradeLegacyIncomeTables(legacyFile());
  const months = tables.incomeMonths as Record<string, unknown>[];
  const payslips = tables.incomePayslips as Record<string, unknown>[];
  const entries = tables.incomeEntries as Record<string, unknown>[];

  assert.equal(months.some((month) => "netIncome" in month || "mealVoucher" in month), false);
  assert.deepEqual(payslips.map((row) => [row.kind, row.netSalary]), [["THIRTEENTH", "0.00"], ["SALARY", "12000.00"]]);
  assert.deepEqual(splitMonths, ["2026-06"]);

  assert.deepEqual(
    entries.map((row) => [row.incomeMonthId, row.kind, row.label, row.amount]),
    [
      [MONTH_A, "MEAL_VOUCHER", null, "1100.00"],
      [MONTH_B, "OTHER", LEGACY_NET_ENTRY_LABEL, "3000.33"],
    ],
  );
  assert.equal(new Set(entries.map((row) => row.id)).size, 2);
  assert.equal(entries[1].createdAt, "2026-07-31T10:00:00.000Z");
  assert.equal(entries[0].createdAt, "2026-06-30T10:00:00.000Z");
});

test("as entradas que o arquivo já tinha continuam, e valores inválidos recusam o arquivo", () => {
  const file = { ...legacyFile(), incomeEntries: [{ id: "x", incomeMonthId: MONTH_A, kind: "FGTS_BIRTHDAY", label: null, amount: "10.00" }] };
  const { tables } = upgradeLegacyIncomeTables(file);
  assert.equal((tables.incomeEntries as unknown[]).length, 3);
  assert.deepEqual((tables.incomeEntries as Record<string, unknown>[])[0].kind, "FGTS_BIRTHDAY");

  const broken = legacyFile();
  broken.incomeMonths[0].netIncome = "doze";
  assert.throws(() => upgradeLegacyIncomeTables(broken), LegacyBackupConversionError);
  const negative = legacyFile();
  negative.incomeMonths[0].mealVoucher = "-5.00";
  assert.throws(() => upgradeLegacyIncomeTables(negative), LegacyBackupConversionError);

  // Tabela presente que não é lista recusa o arquivo (como na versão atual): nunca vira lista vazia, que apagaria dados.
  for (const key of ["incomeMonths", "incomePayslips", "incomeEntries"]) {
    assert.throws(() => upgradeLegacyIncomeTables({ ...legacyFile(), [key]: { id: "x" } }), LegacyBackupConversionError, key);
    assert.throws(() => upgradeLegacyIncomeTables({ ...legacyFile(), [key]: "texto" }), LegacyBackupConversionError, key);
  }
  // Nula vale como ausente, isto é, vazia.
  assert.equal((upgradeLegacyIncomeTables({ ...legacyFile(), incomeEntries: null }).tables.incomeEntries as unknown[]).length, 2);

  // Arquivo sem as tabelas de entradas (versão 1 a 4) também converte.
  const { tables: bare } = upgradeLegacyIncomeTables({ incomeMonths: legacyFile().incomeMonths });
  assert.equal((bare.incomePayslips as unknown[]).length, 0);
  // Sem holerites, cada líquido vira uma entrada: o de junho (mais o VA/VR) e o de julho.
  assert.equal((bare.incomeEntries as unknown[]).length, 3);
});
