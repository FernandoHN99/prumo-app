import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { getIncomeLedger } from "@/modules/income/application/get-income-ledger";
import { exportIncomeBackup, IncomeBackupValidationError, previewIncomeBackup, restoreIncomeBackup } from "@/modules/income/application/income-backup";
import {
  createIncomeMonth,
  deleteIncomeMonth,
  IncomeEditError,
  undoIncomeChange,
  updateIncomeMonth,
  type EntryInput,
  type IncomeMonthInput,
} from "@/modules/income/application/income-editing";
import { monthTotals, summarizeYear, taxableIncomeCents } from "@/modules/income/domain/income";
import { getPensionData } from "@/modules/pension/application/get-pension-summary";
import { paymentCompetence, summarizePensionYear, type WorkedPeriod } from "@/modules/pension/domain/pension";

// Specs 088, 089 e 092, no banco: só roda no schema descartável `teste`
// (pnpm db:test-schema create teste). Na execução normal, em
// public, é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();

const EMPTY = { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null };

/** Oráculo da spec 123: a renda tributável recebida no ano, somada direto das linhas, sem o quadro do ano. */
function receivedTaxableCents(periods: readonly WorkedPeriod[], year: number) {
  return periods
    .filter((period) => period.taxable && paymentCompetence(period).startsWith(`${year}-`))
    .reduce((sum, period) => sum + taxableIncomeCents(period), 0);
}

function september(overrides: Partial<IncomeMonthInput> = {}): IncomeMonthInput {
  return {
    month: "2026-09",
    values: { ...EMPTY, cardSpendCents: 200050 },
    // Spec 107: o líquido fica no holerite de Salário e o VA/VR é uma entrada.
    payslips: [
      { kind: "SALARY", label: null, employer: "ACME", startsOn: "2026-09-01", endsOn: "2026-09-30", grossCents: 1389920, netCents: 905294, prorated: false, taxable: true },
      { kind: "VACATION", label: null, employer: "ACME", startsOn: "2026-09-08", endsOn: "2026-09-13", grossCents: 179045, netCents: 0, prorated: false, taxable: true },
    ],
    entries: [{ kind: "MEAL_VOUCHER", label: null, amountCents: 110000 }],
    ...overrides,
  };
}

before(async () => {
  if (!isolated) return;
  for (const [id, label] of [
    [owner, "dono"],
    [other, "outro com as áreas"],
    [stranger, "amigo só com Investimentos"],
  ]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({
    data: [
      { userId: owner, module: "INCOME" },
      { userId: owner, module: "PENSION" },
      { userId: other, module: "INCOME" },
      { userId: other, module: "PENSION" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  // A carteira de teste sai na ordem das chaves compostas; o resto vai com o usuário.
  const userId = { in: [owner, other, stranger] };
  await prisma.positionTransaction.deleteMany({ where: { userId } });
  await prisma.position.deleteMany({ where: { userId } });
  await prisma.portfolioMonth.deleteMany({ where: { userId } });
  await prisma.account.deleteMany({ where: { userId } });
  await prisma.asset.deleteMany({ where: { userId } });
  await prisma.institution.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

test("sem a concessão, Recebimentos e Previdência recusam leitura, gravação e backup", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => getIncomeLedger()), ModuleAccessError);
  await assert.rejects(as(stranger, () => createIncomeMonth({ ...september(), requestId: randomUUID() })), ModuleAccessError);
  await assert.rejects(as(stranger, () => exportIncomeBackup()), ModuleAccessError);
  await assert.rejects(as(stranger, () => getPensionData()), ModuleAccessError);
  assert.equal(await prisma.incomeMonth.count({ where: { userId: stranger } }), 0);
});

test("mês com holerites: repetir o pedido não duplica, e o mês é único por usuário", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  assert.deepEqual(await as(owner, () => createIncomeMonth({ ...september(), requestId })), { repeated: false });
  assert.deepEqual(await as(owner, () => createIncomeMonth({ ...september(), requestId })), { repeated: true });
  await assert.rejects(as(owner, () => createIncomeMonth({ ...september(), requestId: randomUUID() })), IncomeEditError);

  const ledger = await as(owner, () => getIncomeLedger());
  assert.equal(ledger.months.length, 1);
  assert.equal(ledger.months[0].payslips.length, 2);
  assert.equal(summarizeYear(ledger.months, 2026).totals.balanceCents, 905294 + 110000 - 200050);
  assert.deepEqual(ledger.employers, ["ACME"]);

  // O outro usuário pode lançar o mesmo mês, e um não vê o do outro.
  await as(other, () => createIncomeMonth({ ...september(), requestId: randomUUID() }));
  assert.equal((await as(other, () => getIncomeLedger())).months.length, 1);
  await assert.rejects(as(other, () => deleteIncomeMonth(requestId)), IncomeEditError);
  assert.equal(await prisma.incomeMonth.count({ where: { id: requestId } }), 1);
});

test("salvar troca os holerites inteiros e recusa período fora do mês", { skip: !isolated }, async () => {
  const id = (await as(owner, () => getIncomeLedger())).months[0].id;
  await as(owner, () =>
    updateIncomeMonth(id, september({ payslips: [{ kind: "OTHER", label: "Bônus", employer: "ACME", startsOn: "2026-09-01", endsOn: "2026-09-30", grossCents: 100000, netCents: 0, prorated: false, taxable: true }] })),
  );
  const saved = (await as(owner, () => getIncomeLedger())).months[0];
  assert.deepEqual(saved.payslips.map((payslip) => [payslip.kind, payslip.label]), [["OTHER", "Bônus"]]);

  await assert.rejects(
    as(owner, () =>
      updateIncomeMonth(id, september({ payslips: [{ kind: "SALARY", label: null, employer: "ACME", startsOn: "2026-08-31", endsOn: "2026-09-30", grossCents: 100, netCents: 0, prorated: false, taxable: true }] })),
    ),
    IncomeEditError,
  );
  assert.equal((await as(owner, () => getIncomeLedger())).months[0].payslips.length, 1);
});

test("excluir o mês leva os holerites, e o desfazer devolve tudo", { skip: !isolated }, async () => {
  const before = (await as(owner, () => getIncomeLedger())).months;
  const { undoToken } = await as(owner, () => deleteIncomeMonth(before[0].id));
  assert.equal(await prisma.incomePayslip.count({ where: { userId: owner } }), 0);

  // Só o dono desfaz.
  await assert.rejects(as(other, () => undoIncomeChange(undoToken)), IncomeEditError);
  await as(owner, () => undoIncomeChange(undoToken));
  assert.deepEqual((await as(owner, () => getIncomeLedger())).months, before);
});

test("o banco recusa bruto zero, líquido negativo e período invertido", { skip: !isolated }, async () => {
  const month = await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner } });
  const payslip = { userId: owner, incomeMonthId: month.id, employer: "X", startsOn: new Date("2026-09-01"), endsOn: new Date("2026-09-30") };
  await assert.rejects(prisma.incomePayslip.create({ data: { ...payslip, grossSalary: "0", netSalary: "0" } }));
  await assert.rejects(prisma.incomePayslip.create({ data: { ...payslip, grossSalary: "10", netSalary: "0", endsOn: new Date("2026-08-01") } }));
  // Só as saídas podem ser negativas (spec 099): o líquido do holerite (spec 107) continua recusando o negativo.
  await assert.rejects(prisma.incomePayslip.create({ data: { ...payslip, grossSalary: "10", netSalary: "-1" } }));
  assert.equal(await prisma.incomePayslip.count({ where: { userId: owner, employer: "X" } }), 0);
});

test("saída negativa: o banco aceita, o balanço sobe e o backup faz a ida e volta", { skip: !isolated }, async () => {
  const month = await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner } });
  const before = { cardSpend: month.cardSpend, pixSpend: month.pixSpend, mealVoucherSpend: month.mealVoucherSpend };

  try {
    await prisma.incomeMonth.update({ where: { id: month.id }, data: { cardSpend: "-120.50", pixSpend: "-300", mealVoucherSpend: "-0.01" } });

    const saved = (await as(owner, () => getIncomeLedger())).months.find((item) => item.id === month.id)!;
    assert.deepEqual([saved.cardSpendCents, saved.pixSpendCents, saved.mealVoucherSpendCents], [-12050, -30000, -1]);
    const totals = summarizeYear([saved], 2026).totals;
    assert.equal(totals.spendCents, -42051);
    assert.equal(totals.balanceCents, totals.incomeCents + 42051);

    const exported = await as(owner, () => exportIncomeBackup());
    const row = exported.tables.incomeMonths.find((item) => item.id === month.id) as Record<string, unknown>;
    assert.deepEqual([row.cardSpend, row.pixSpend, row.mealVoucherSpend], ["-120.5", "-300", "-0.01"]);
    await as(owner, () => restoreIncomeBackup(exported));
    assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables.incomeMonths, exported.tables.incomeMonths);

    // O arquivo continua recusando entrada negativa: o líquido do holerite.
    const negativeNet = structuredClone(exported);
    (negativeNet.tables.incomePayslips[0] as Record<string, unknown>).netSalary = "-1";
    await assert.rejects(as(owner, () => restoreIncomeBackup(negativeNet)), IncomeBackupValidationError, "líquido negativo");
    // As colunas antigas saíram do formato (spec 107): num arquivo da versão 7 elas são campo desconhecido.
    const oldColumn = structuredClone(exported);
    (oldColumn.tables.incomeMonths.find((item) => item.id === month.id) as Record<string, unknown>).netIncome = "1";
    await assert.rejects(as(owner, () => restoreIncomeBackup(oldColumn)), IncomeBackupValidationError, "netIncome na versão 7");
  } finally {
    await prisma.incomeMonth.update({ where: { id: month.id }, data: before });
  }
});

test("outras entradas: gravar, trocar a lista, manter quando ausente, desfazer a exclusão e escopo (spec 100)", { skip: !isolated }, async () => {
  const current = (await as(owner, () => getIncomeLedger())).months[0];
  // O mês de setembro já tem o VA/VR como entrada (spec 107): cada lista abaixo o mantém.
  const keep: EntryInput[] = current.entries.map(({ kind, label, amountCents }) => ({ kind, label, amountCents }));
  assert.deepEqual(keep.map((entry) => entry.kind), ["MEAL_VOUCHER"]);
  const input = (entries?: EntryInput[]): IncomeMonthInput => ({
    month: current.month,
    values: {
      cardSpendCents: current.cardSpendCents,
      pixSpendCents: current.pixSpendCents,
      mealVoucherSpendCents: current.mealVoucherSpendCents,
    },
    payslips: current.payslips.map((payslip) => ({
      kind: payslip.kind,
      label: payslip.label,
      employer: payslip.employer,
      startsOn: payslip.startsOn,
      endsOn: payslip.endsOn,
      grossCents: payslip.grossCents,
      netCents: payslip.netCents,
      prorated: payslip.prorated,
      taxable: payslip.taxable,
    })),
    entries,
  });
  const read = async () => (await as(owner, () => getIncomeLedger())).months.find((item) => item.id === current.id)!;

  try {
    await as(owner, () =>
      updateIncomeMonth(current.id, input([...keep, { kind: "FGTS_BIRTHDAY", label: "ignorado", amountCents: 363666 }, { kind: "OTHER", label: "  Venda   do monitor ", amountCents: 50000 }])),
    );
    const saved = await read();
    // O nome livre só vale no tipo Outro, e os espaços sobrando saem.
    assert.deepEqual(saved.entries.map((entry) => [entry.kind, entry.label, entry.amountCents]), [["MEAL_VOUCHER", null, 110000], ["FGTS_BIRTHDAY", null, 363666], ["OTHER", "Venda do monitor", 50000]]);
    const totals = summarizeYear([saved], 2026).totals;
    assert.equal(totals.incomeCents, summarizeYear([current], 2026).totals.incomeCents + 413666);
    // O bruto e a Previdência não enxergam as entradas.
    assert.equal(totals.grossCents, summarizeYear([current], 2026).totals.grossCents);

    // Sem a lista, as entradas ficam; com a lista, ela troca inteira.
    await as(owner, () => updateIncomeMonth(current.id, input(undefined)));
    assert.equal((await read()).entries.length, 3);
    await as(owner, () => updateIncomeMonth(current.id, input([...keep, { kind: "REIMBURSEMENT", label: null, amountCents: 1000 }])));
    assert.deepEqual((await read()).entries.map((entry) => entry.kind), ["MEAL_VOUCHER", "REIMBURSEMENT"]);

    // Regras: valor positivo e nome no tipo Outro, no servidor e no banco.
    await assert.rejects(as(owner, () => updateIncomeMonth(current.id, input([...keep, { kind: "OTHER", label: " ", amountCents: 100 }]))), IncomeEditError);
    await assert.rejects(as(owner, () => updateIncomeMonth(current.id, input([...keep, { kind: "SALE", label: null, amountCents: 0 }]))), IncomeEditError);
    assert.equal((await read()).entries.length, 2);
    await assert.rejects(prisma.incomeEntry.create({ data: { userId: owner, incomeMonthId: current.id, kind: "SALE", amount: "0" } }));
    await assert.rejects(prisma.incomeEntry.create({ data: { userId: owner, incomeMonthId: current.id, kind: "SALE", amount: "-5" } }));

    // Excluir o mês leva as entradas, e o desfazer devolve tudo.
    const before = await read();
    const { undoToken } = await as(owner, () => deleteIncomeMonth(current.id));
    assert.equal(await prisma.incomeEntry.count({ where: { userId: owner } }), 0);
    await as(owner, () => undoIncomeChange(undoToken));
    assert.deepEqual(await read(), before);

    // Cada usuário só vê as próprias: o outro tem o VA/VR do próprio setembro, e nada do que o dono lançou.
    const foreign = (await as(other, () => getIncomeLedger())).months.flatMap((item) => item.entries);
    assert.deepEqual([...new Set(foreign.map((entry) => entry.kind))], ["MEAL_VOUCHER"]);
  } finally {
    await as(owner, () => updateIncomeMonth(current.id, input(keep)));
  }

  assert.equal(await prisma.incomeEntry.count({ where: { userId: owner } }), 1);
});

test("outras entradas no backup: ida e volta, conferência estrita e a versão 4 sem elas", { skip: !isolated }, async () => {
  const month = await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner } });

  try {
    await prisma.incomeEntry.createMany({
      data: [
        { userId: owner, incomeMonthId: month.id, kind: "FGTS_BIRTHDAY", amount: "3636.66" },
        { userId: owner, incomeMonthId: month.id, kind: "OTHER", label: "Venda", amount: "500" },
      ],
    });
    const exported = await as(owner, () => exportIncomeBackup());
    assert.equal(exported.version, 8);
    // O VA/VR do mês de setembro (spec 107) e as duas entradas criadas aqui.
    assert.equal(exported.tables.incomeEntries.length, 3);
    assert.ok(!("userId" in exported.tables.incomeEntries[0]));
    await as(owner, () => restoreIncomeBackup(exported));
    assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables.incomeEntries, exported.tables.incomeEntries);

    const broken = (change: (file: ReturnType<typeof structuredClone<typeof exported>>) => void) => {
      const file = structuredClone(exported);
      change(file);
      return as(owner, () => restoreIncomeBackup(file));
    };
    const entry = (file: typeof exported) => file.tables.incomeEntries[0] as Record<string, unknown>;
    await assert.rejects(broken((file) => (entry(file).amount = "0")), IncomeBackupValidationError, "valor zero");
    await assert.rejects(broken((file) => (entry(file).amount = "-1")), IncomeBackupValidationError, "valor negativo");
    await assert.rejects(broken((file) => (entry(file).kind = "BONUS")), IncomeBackupValidationError, "tipo desconhecido");
    await assert.rejects(broken((file) => (entry(file).userId = owner)), IncomeBackupValidationError, "userId");
    await assert.rejects(broken((file) => (entry(file).incomeMonthId = randomUUID())), IncomeBackupValidationError, "mês que não existe");
    await assert.rejects(
      broken((file) => ((file.tables.incomeEntries.find((row) => row.kind === "OTHER") as Record<string, unknown>).label = null)),
      IncomeBackupValidationError,
      "tipo Outro sem nome",
    );

    // Arquivo da versão 4: sem a tabela, ela vale como vazia (e a restauração substitui as entradas).
    const legacy = structuredClone(exported) as unknown as { version: number; tables: Record<string, unknown> };
    legacy.version = 4;
    delete legacy.tables.incomeEntries;
    await as(owner, () => restoreIncomeBackup(legacy as unknown as typeof exported));
    assert.equal(await prisma.incomeEntry.count({ where: { userId: owner } }), 0);
  } finally {
    await prisma.incomeEntry.deleteMany({ where: { userId: owner, kind: { not: "MEAL_VOUCHER" } } });
    // O arquivo da versão 4 acima devolveu o mês sem o VA/VR: ele volta para os testes seguintes.
    const restored = await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2026-09-01T00:00:00Z") } });
    if ((await prisma.incomeEntry.count({ where: { userId: owner, kind: "MEAL_VOUCHER" } })) === 0) {
      await prisma.incomeEntry.create({ data: { userId: owner, incomeMonthId: restored.id, kind: "MEAL_VOUCHER", amount: "1100" } });
    }
  }
});

test("backup da área: ida e volta exata, estrito e sem tocar na carteira", { skip: !isolated }, async () => {
  const institution = await prisma.institution.create({ data: { userId: owner, name: "Inter", normalizedName: "inter" } });
  const exported = await as(owner, () => exportIncomeBackup());
  assert.equal(exported.tables.incomeMonths.length, 1);
  assert.ok(!("userId" in exported.tables.incomeMonths[0]));

  await as(owner, () => restoreIncomeBackup(exported));
  assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables, exported.tables);
  assert.equal(await prisma.institution.count({ where: { id: institution.id } }), 1);

  const withUser = structuredClone(exported);
  (withUser.tables.incomeMonths[0] as Record<string, unknown>).userId = owner;
  await assert.rejects(as(owner, () => restoreIncomeBackup(withUser)), IncomeBackupValidationError);
  await assert.rejects(
    as(owner, () => restoreIncomeBackup({ format: "prumo-backup", version: 5, exportedAt: new Date().toISOString(), tables: {} })),
    IncomeBackupValidationError,
  );
});

test("Previdência: aportes só das posições de previdência do próprio usuário", { skip: !isolated }, async () => {
  const institution = await prisma.institution.findFirstOrThrow({ where: { userId: owner } });
  const account = await prisma.account.create({ data: { userId: owner, institutionId: institution.id, name: "Principal" } });
  const [pension, legacy, fund] = await Promise.all([
    prisma.asset.create({ data: { userId: owner, normalizedKey: "p1", name: "Previdência - Fundo Exemplo", baseCurrency: "BRL", assetType: "pension" } }),
    // Ativo antigo, sem tipo: o nome basta para ser previdência.
    prisma.asset.create({ data: { userId: owner, normalizedKey: "p2", name: "Previdência antiga", baseCurrency: "BRL" } }),
    prisma.asset.create({ data: { userId: owner, normalizedKey: "f1", name: "CDB", baseCurrency: "BRL", assetType: "fixed-income" } }),
  ]);
  const month = await prisma.portfolioMonth.create({ data: { userId: owner, referenceDate: new Date("2026-09-01") } });
  const position = (assetId: string) =>
    prisma.position.create({ data: { userId: owner, portfolioMonthId: month.id, accountId: account.id, assetId, quantity: "1000", totalBrl: "1000" } });
  const [p1, p2, p3] = await Promise.all([position(pension.id), position(legacy.id), position(fund.id)]);
  const movement = (positionId: string, kind: "OPENING" | "CONTRIBUTION" | "INCOME", amount: string, transferId: string | null = null) =>
    prisma.positionTransaction.create({
      data: { userId: owner, positionId, kind, occurredOn: new Date("2026-09-02"), quantity: amount, amountBrl: amount, transferId },
    });
  await movement(p1.id, "CONTRIBUTION", "2000");
  await movement(p1.id, "INCOME", "50");
  await movement(p1.id, "CONTRIBUTION", "300", randomUUID());
  await movement(p2.id, "OPENING", "500");
  await movement(p3.id, "CONTRIBUTION", "999");

  const data = await as(owner, () => getPensionData());
  const year = summarizePensionYear(data.contributions, data.periods, 2026);
  assert.equal(year.contributedCents, 250000);
  assert.deepEqual(year.contributions.map((contribution) => contribution.kind).sort(), ["CONTRIBUTION", "OPENING"]);
  assert.equal(year.taxableCents, 100000);
  // A Previdência lê o bruto e o tributável, nunca o líquido (spec 107): ele nem sai do banco (spec 119).
  assert.ok(data.periods.length > 0);
  assert.ok(data.periods.every((period) => !("netCents" in period)));

  // O outro usuário não vê nada disso.
  const others = await as(other, () => getPensionData());
  assert.equal(others.contributions.length, 0);
});

// As cargas reais (backups/, fora do Git) trazem ao lado os totais esperados num `.expected.json`, também
// fora do Git: os valores do dono não entram no repositório público (docs/privacidade.md).
const SHEET = "backups/recebimentos/recebimentos-planilha-2026-10-07.backup.json";
const expectedFor = (file: string) => JSON.parse(readFileSync(file.replace(/\.backup\.json$/, ".expected.json"), "utf8"));

test("carga da planilha: 21 meses e 24 holerites, idempotente e reconciliada", { skip: !isolated || !existsSync(SHEET) }, async () => {
  const file = JSON.parse(readFileSync(SHEET, "utf8")) as unknown;
  const expected = expectedFor(SHEET);
  await as(other, () => restoreIncomeBackup(file));
  await as(other, () => restoreIncomeBackup(file));
  const ledger = await as(other, () => getIncomeLedger());
  assert.equal(ledger.months.length, 21);
  assert.equal(ledger.months.flatMap((month) => month.payslips).length, 24);

  const totals = summarizeYear(ledger.months, 2026).totals;
  assert.deepEqual([totals.incomeCents, totals.spendCents, totals.balanceCents], expected.totals2026);

  const data = await as(other, () => getPensionData());
  // Spec 123: a renda de cada ano é a recebida nele (salário no mês seguinte ao registro).
  assert.equal(summarizePensionYear(data.contributions, data.periods, 2025).taxableCents, receivedTaxableCents(data.periods, 2025));
  assert.equal(summarizePensionYear(data.contributions, data.periods, 2026).taxableCents, receivedTaxableCents(data.periods, 2026));
});

// Spec 094: horas do mês. Só o banco e o backup; nenhuma tela as usa ainda.
const march = (): IncomeMonthInput => ({
  month: "2026-03",
  values: EMPTY,
  payslips: [{ kind: "SALARY", label: null, employer: "ACME", startsOn: "2026-03-01", endsOn: "2026-03-31", grossCents: 1061330, netCents: 786779, prorated: false, taxable: true }],
});

test("horas do mês: uma linha por tipo, limites do banco, escopo e desfazer da exclusão", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  await as(owner, () => createIncomeMonth({ ...march(), requestId }));

  const hours = { userId: owner, incomeMonthId: requestId };
  await prisma.incomeHourRecord.create({
    data: { ...hours, kind: "NORMAL", paidHours: "200", paidAmount: "9702.32", note: "teste" },
  });
  await prisma.incomeHourRecord.create({ data: { ...hours, kind: "OVERTIME_75", paidHours: "9", paidAmount: "764.06" } });

  // Nulo é "não informado": a linha só com o tipo vale.
  await prisma.incomeHourRecord.create({ data: { ...hours, kind: "OVERTIME_50" } });
  await prisma.incomeHourRecord.delete({ where: { incomeMonthId_kind: { incomeMonthId: requestId, kind: "OVERTIME_50" } } });

  await assert.rejects(prisma.incomeHourRecord.create({ data: { ...hours, kind: "NORMAL", paidHours: "1" } }), "um registro por mês e tipo");
  await assert.rejects(prisma.incomeHourRecord.create({ data: { ...hours, kind: "OVERTIME_100", paidHours: "-1" } }), "horas negativas");
  await assert.rejects(prisma.incomeHourRecord.create({ data: { ...hours, kind: "OVERTIME_100", paidHours: "744.01" } }), "mais que o mês");
  await assert.rejects(prisma.incomeHourRecord.create({ data: { ...hours, kind: "OVERTIME_100", paidAmount: "-0.01" } }), "valor negativo");
  await assert.rejects(
    prisma.incomeHourRecord.create({ data: { userId: other, incomeMonthId: requestId, kind: "OVERTIME_100" } }),
    "o mês de outro usuário não aceita horas",
  );

  // Salvar o mês troca os holerites, não as horas.
  await as(owner, () => updateIncomeMonth(requestId, march()));
  assert.equal(await prisma.incomeHourRecord.count({ where: hours }), 2);

  const before = await prisma.incomeHourRecord.findMany({ where: hours, orderBy: { kind: "asc" } });
  const { undoToken } = await as(owner, () => deleteIncomeMonth(requestId));
  assert.equal(await prisma.incomeHourRecord.count({ where: hours }), 0, "as horas saem com o mês");

  await as(owner, () => undoIncomeChange(undoToken));
  const after = await prisma.incomeHourRecord.findMany({ where: hours, orderBy: { kind: "asc" } });
  // O desfazer grava de novo, então só o updatedAt muda.
  const stable = (rows: typeof before) => rows.map((row) => ({ ...row, updatedAt: null }));
  assert.deepEqual(stable(after), stable(before), "o desfazer devolve as horas com os mesmos valores");
});

test("backup das horas: ida e volta exata e conferência estrita", { skip: !isolated }, async () => {
  const exported = await as(owner, () => exportIncomeBackup());
  assert.equal(exported.version, 8);
  assert.equal(exported.tables.incomeHourRecords.length, 2);
  assert.ok(!("userId" in exported.tables.incomeHourRecords[0]));

  await as(owner, () => restoreIncomeBackup(exported));
  assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables, exported.tables);

  const broken = (change: (file: ReturnType<typeof structuredClone<typeof exported>>) => void) => {
    const file = structuredClone(exported);
    change(file);
    return as(owner, () => restoreIncomeBackup(file));
  };
  const first = (file: typeof exported) => file.tables.incomeHourRecords[0] as Record<string, unknown>;

  await assert.rejects(broken((file) => (first(file).userId = owner)), IncomeBackupValidationError, "userId");
  await assert.rejects(broken((file) => (first(file).kind = "OVERTIME_200")), IncomeBackupValidationError, "tipo desconhecido");
  await assert.rejects(broken((file) => (first(file).paidHours = "744.01")), IncomeBackupValidationError, "mais que o mês");
  await assert.rejects(broken((file) => (first(file).workedHours = null)), IncomeBackupValidationError, "na versão 4, a coluna saiu");
  await assert.rejects(broken((file) => (first(file).paidAmount = "-1")), IncomeBackupValidationError, "valor negativo");
  await assert.rejects(broken((file) => (first(file).incomeMonthId = randomUUID())), IncomeBackupValidationError, "mês que não existe");
  await assert.rejects(
    broken((file) => file.tables.incomeHourRecords.push({ ...first(file), id: randomUUID() })),
    IncomeBackupValidationError,
    "mesmo tipo duas vezes no mês",
  );
  await assert.rejects(broken((file) => (file.version = 9)), IncomeBackupValidationError, "versão mais nova");

  // A versão 1 não tem a tabela de horas: vale como vazia.
  const v1 = { ...structuredClone(exported), version: 1, tables: { ...exported.tables, incomeHourRecords: undefined } };
  await as(owner, () => restoreIncomeBackup(v1));
  assert.equal(await prisma.incomeHourRecord.count({ where: { userId: owner } }), 0);
});

const PAYSLIPS_2026 = "backups/recebimentos/recebimentos-holerites-2026-10-08.backup.json";

test(
  "carga dos holerites de 2026: 13º de junho, 18 linhas de horas, julho e setembro corrigidos",
  { skip: !isolated || !existsSync(PAYSLIPS_2026) },
  async () => {
    const file = JSON.parse(readFileSync(PAYSLIPS_2026, "utf8")) as unknown;
    const expected = expectedFor(PAYSLIPS_2026);
    await as(other, () => restoreIncomeBackup(file));
    await as(other, () => restoreIncomeBackup(file));

    const ledger = await as(other, () => getIncomeLedger());
    assert.equal(ledger.months.length, 21);
    assert.equal(ledger.months.flatMap((month) => month.payslips).length, 25);

    // Diferenças para a planilha da spec 092: o líquido de julho é o do holerite
    // (centavos a mais) e as férias de setembro não contam duas vezes na renda
    // tributável. O 13º de junho não entra na renda tributável.
    const totals = summarizeYear(ledger.months, 2026).totals;
    assert.deepEqual([totals.incomeCents, totals.spendCents, totals.balanceCents], expected.totals2026);
    const data = await as(other, () => getPensionData());
    assert.equal(summarizePensionYear(data.contributions, data.periods, 2026).taxableCents, receivedTaxableCents(data.periods, 2026));

    const monthOf = (competence: string) => ledger.months.find((month) => month.month === competence)!;
    // O arquivo é da versão 2: o líquido do mês passou para o holerite (spec 107) e o total das entradas não mudou.
    assert.equal(monthTotals(monthOf("2026-07")).netIncomeCents, expected.julyNetCents);
    // O arquivo é da versão 2, sem `taxable`: a conversão usa o tipo, como era antes.
    assert.deepEqual(
      ledger.months.flatMap((month) => month.payslips).filter((payslip) => !payslip.taxable).map((payslip) => payslip.kind),
      ["THIRTEENTH"],
    );
    const september = monthOf("2026-09").payslips;
    assert.equal(september.reduce((sum, payslip) => sum + payslip.grossCents, 0), expected.septemberGrossCents, "setembro tem o total do holerite, sem duplicar as férias");
    assert.deepEqual(september.map((payslip) => payslip.kind).sort(), ["SALARY", "VACATION"]);

    const records = await prisma.incomeHourRecord.findMany({ where: { userId: other }, include: { month: true } });
    assert.equal(records.length, 18);

    const of = (month: string, kind: "NORMAL" | "OVERTIME_50" | "OVERTIME_75" | "OVERTIME_100") =>
      records.find((record) => record.month.month.toISOString().startsWith(month) && record.kind === kind);
    assert.equal(of("2026-09", "NORMAL")?.paidHours?.toString(), "173.33");
    assert.equal(of("2026-09", "OVERTIME_75")?.paidHours?.toString(), "18");
    assert.equal(of("2026-09", "OVERTIME_100")?.paidAmount?.toString(), expected.septemberOvertime100Amount);
    assert.equal(of("2026-06", "OVERTIME_50")?.paidHours?.toString(), "49");
    assert.equal(of("2026-03", "OVERTIME_75")?.paidAmount?.toString(), expected.marchOvertime75Amount);
    assert.equal(of("2026-04", "OVERTIME_50"), undefined);

    // Horas normais, extras e DSR de agosto somam o total de vencimentos do holerite.
    const august = records.filter((record) => record.month.month.toISOString().startsWith("2026-08"));
    const paidCents = august.reduce((sum, record) => sum + Math.round(Number(record.paidAmount) * 100), 0);
    assert.equal(paidCents + expected.augustDsrCents, expected.augustGrossCents);

    // O escopo por usuário vale para as horas: cada um exporta só as suas.
    assert.equal((await as(other, () => exportIncomeBackup())).tables.incomeHourRecords.length, 18);
    assert.equal((await as(owner, () => exportIncomeBackup())).tables.incomeHourRecords.length, 0);
  },
);

// Spec 095: cada linha do holerite diz se é tributável; o tipo só sugere o padrão.
test("tributável por holerite: gravar, trocar, desfazer e converter backups antigos", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const line = (kind: "SALARY" | "THIRTEENTH", taxable: boolean, grossCents: number) => ({
    kind,
    label: null,
    employer: "ACME",
    startsOn: "2026-11-01",
    endsOn: "2026-11-30",
    grossCents,
    netCents: 0,
    prorated: false,
    taxable,
  });
  const month = (taxableSalary: boolean, taxableThirteenth: boolean): IncomeMonthInput => ({
    month: "2026-11",
    values: EMPTY,
    payslips: [line("SALARY", taxableSalary, 1000000), line("THIRTEENTH", taxableThirteenth, 500000)],
  });
  const flags = async () =>
    (await as(owner, () => getIncomeLedger())).months
      .find((entry) => entry.id === requestId)!
      .payslips.map((payslip) => [payslip.kind, payslip.taxable] as const)
      .sort(([a], [b]) => a.localeCompare(b));
  const pension = async () => {
    const data = await as(owner, () => getPensionData());
    return summarizePensionYear(data.contributions, data.periods, 2026)
      .periods.filter((period) => period.month === "2026-11")
      .map((period) => [period.kind, period.counted] as const)
      .sort(([a], [b]) => a.localeCompare(b));
  };

  // Marcação contrária ao padrão do tipo: salário fora e 13º dentro.
  await as(owner, () => createIncomeMonth({ ...month(false, true), requestId }));
  assert.deepEqual(await flags(), [["SALARY", false], ["THIRTEENTH", true]]);
  assert.deepEqual(await pension(), [["SALARY", false], ["THIRTEENTH", true]], "a Previdência segue a marcação");

  await as(owner, () => updateIncomeMonth(requestId, month(true, false)));
  assert.deepEqual(await flags(), [["SALARY", true], ["THIRTEENTH", false]]);

  const { undoToken } = await as(owner, () => deleteIncomeMonth(requestId));
  await as(owner, () => undoIncomeChange(undoToken));
  assert.deepEqual(await flags(), [["SALARY", true], ["THIRTEENTH", false]], "o desfazer devolve a marcação");

  // Versão 3: `taxable` obrigatório e na ida e volta.
  const exported = await as(owner, () => exportIncomeBackup());
  assert.ok(exported.tables.incomePayslips.every((row) => typeof row.taxable === "boolean"));
  await as(owner, () => restoreIncomeBackup(exported));
  assert.deepEqual((await as(owner, () => exportIncomeBackup())).tables, exported.tables);

  const without = (version: number, which: "first" | "all") => {
    const file = structuredClone(exported);
    file.version = version;
    file.tables.incomePayslips.forEach((row, index) => {
      if (which === "all" || index === 0) delete (row as Record<string, unknown>).taxable;
    });
    return file;
  };
  await assert.rejects(as(owner, () => restoreIncomeBackup(without(3, "first"))), IncomeBackupValidationError, "na versão 3, sem taxable");

  // Versões 1 e 2 não têm o campo: a conversão usa o tipo (13º fora, o resto dentro).
  await as(owner, () => restoreIncomeBackup(without(2, "all")));
  assert.deepEqual(await flags(), [["SALARY", true], ["THIRTEENTH", false]]);
  await as(owner, () => restoreIncomeBackup(without(1, "all")));
  assert.deepEqual(await flags(), [["SALARY", true], ["THIRTEENTH", false]]);
});

// Spec 107: o líquido é de cada holerite e o VA/VR é uma entrada. O servidor confere o líquido, e os backups
// das versões 1 a 6 (líquido e VA/VR no mês) entram convertidos, sem mudar o total de entradas de nenhum mês.
test("o líquido do holerite: zero vale, negativo é recusado no servidor", { skip: !isolated }, async () => {
  const requestId = randomUUID();
  const line = (netCents: number) => ({
    kind: "SALARY" as const,
    label: null,
    employer: "ACME",
    startsOn: "2026-12-01",
    endsOn: "2026-12-31",
    grossCents: 1000000,
    netCents,
    prorated: false,
    taxable: true,
  });

  await assert.rejects(as(owner, () => createIncomeMonth({ month: "2026-12", values: EMPTY, payslips: [line(-1)], requestId })), IncomeEditError);
  assert.equal(await prisma.incomeMonth.count({ where: { id: requestId } }), 0);

  await as(owner, () => createIncomeMonth({ month: "2026-12", values: EMPTY, payslips: [line(0)], requestId }));
  const saved = (await as(owner, () => getIncomeLedger())).months.find((entry) => entry.id === requestId)!;
  assert.deepEqual(saved.payslips.map((payslip) => payslip.netCents), [0]);
  // O mês só com holerite conta como lançado, mesmo com líquido zero.
  assert.equal(monthTotals(saved).hasValues, true);

  await as(owner, () => updateIncomeMonth(requestId, { month: "2026-12", values: EMPTY, payslips: [line(987654)] }));
  assert.equal(monthTotals((await as(owner, () => getIncomeLedger())).months.find((entry) => entry.id === requestId)!).incomeCents, 987654);
  await as(owner, () => deleteIncomeMonth(requestId));
});

function legacyBackup(version: number) {
  const user = (id: string) => ({ id, createdAt: "2026-01-31T10:00:00.000Z", updatedAt: "2026-01-31T10:00:00.000Z" });
  const months = [
    // Um holerite: o líquido vai para ele. Com VA/VR.
    { ...user("11111111-1111-4111-8111-111111111111"), month: "2026-01-01", netIncome: "7000.10", mealVoucher: "500.05", cardSpend: "10.00", pixSpend: null, mealVoucherSpend: null },
    // Dois holerites: o líquido todo no Salário (o 13º tem o bruto maior).
    { ...user("22222222-2222-4222-8222-222222222222"), month: "2026-02-01", netIncome: "12000.00", mealVoucher: null, cardSpend: null, pixSpend: null, mealVoucherSpend: null },
    // Sem holerite: o líquido vira uma entrada, e o VA/VR outra.
    { ...user("33333333-3333-4333-8333-333333333333"), month: "2026-03-01", netIncome: "3000.33", mealVoucher: "200.00", cardSpend: null, pixSpend: null, mealVoucherSpend: null },
  ];
  const payslip = (id: string, monthId: string, kind: string, gross: string, startsOn: string, endsOn: string) => ({
    ...user(id),
    incomeMonthId: monthId,
    kind,
    label: null,
    employer: "ACME",
    startsOn,
    endsOn,
    grossSalary: gross,
    prorated: false,
    taxable: kind !== "THIRTEENTH",
  });
  return {
    format: "prumo-recebimentos",
    version,
    exportedAt: "2026-11-05T10:00:00.000Z",
    tables: {
      incomeMonths: months,
      incomePayslips: [
        payslip("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", months[0].id, "SALARY", "9000.00", "2026-01-01", "2026-01-31"),
        payslip("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", months[1].id, "THIRTEENTH", "20000.00", "2026-02-01", "2026-02-28"),
        payslip("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3", months[1].id, "SALARY", "10000.00", "2026-02-01", "2026-02-28"),
      ],
      // As tabelas que a versão já exportava vêm sempre no arquivo, mesmo vazias (spec 145).
      ...(version >= 2 ? { incomeHourRecords: [] } : {}),
      ...(version >= 4 ? { overtimeRules: [], overtimeMonths: [], overtimeDays: [], overtimePayments: [] } : {}),
      ...(version >= 6 ? { incomeDocuments: [] } : {}),
      incomeEntries: version >= 5 ? [{ ...user("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"), incomeMonthId: months[0].id, kind: "FGTS_BIRTHDAY", label: null, amount: "1000.00" }] : undefined,
    },
  };
}

test("backup da versão 6 (e das anteriores): o líquido vai para o holerite, o VA/VR para uma entrada, e o total do mês não muda", { skip: !isolated }, async () => {
  const legacyUser = randomUUID();
  await prisma.user.create({ data: { id: legacyUser, name: "legado", email: `${legacyUser}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId: legacyUser, module: "INCOME" } });

  try {
    for (const version of [1, 4, 6]) {
      const file = legacyBackup(version);
      const preview = await as(legacyUser, () => previewIncomeBackup(file));
      assert.equal(preview.version, version);
      assert.match((preview.warnings ?? []).join(" "), /passa para o holerite de Salário de maior bruto.*2026-02/);

      await as(legacyUser, () => restoreIncomeBackup(file));
      const ledger = await as(legacyUser, () => getIncomeLedger());
      const byMonth = (competence: string) => ledger.months.find((entry) => entry.month === competence)!;

      assert.deepEqual(byMonth("2026-01").payslips.map((payslip) => payslip.netCents), [700010]);
      assert.deepEqual(byMonth("2026-02").payslips.map((payslip) => [payslip.kind, payslip.netCents]).sort(), [["SALARY", 1200000], ["THIRTEENTH", 0]]);
      assert.deepEqual(byMonth("2026-03").payslips, []);
      assert.deepEqual(byMonth("2026-03").entries.map((entry) => [entry.kind, entry.label, entry.amountCents]), [
        ["OTHER", "Líquido do mês (sem holerite)", 300033],
        ["MEAL_VOUCHER", null, 20000],
      ]);

      // O total de entradas de cada mês é o de antes: líquido + VA/VR + entradas que o arquivo já tinha.
      const income = (competence: string) => monthTotals(byMonth(competence)).incomeCents;
      assert.deepEqual([income("2026-01"), income("2026-02"), income("2026-03")], [700010 + 50005 + (version >= 5 ? 100000 : 0), 1200000, 300033 + 20000]);

      // Um arquivo antigo restaurado e exportado de novo já sai na versão atual, sem as colunas antigas.
      const again = await as(legacyUser, () => exportIncomeBackup());
      assert.equal(again.version, 8);
      assert.equal(again.tables.incomeMonths.some((row) => "netIncome" in row || "mealVoucher" in row), false);
      await as(legacyUser, () => restoreIncomeBackup(again));
      assert.deepEqual((await as(legacyUser, () => exportIncomeBackup())).tables, again.tables);
    }

    // Tabela que não é lista recusa o arquivo inteiro, sem apagar o que já está gravado.
    for (const key of ["incomeEntries", "incomePayslips", "incomeMonths"]) {
      const objectTable = legacyBackup(6) as unknown as { tables: Record<string, unknown> };
      objectTable.tables[key] = { id: "x" };
      await assert.rejects(as(legacyUser, () => restoreIncomeBackup(objectTable)), IncomeBackupValidationError, `${key} como objeto`);
    }
    assert.equal((await as(legacyUser, () => getIncomeLedger())).months.length, 3);

    // Valor antigo inválido recusa o arquivo inteiro, sem gravar nada.
    const broken = legacyBackup(6);
    (broken.tables.incomeMonths[0] as Record<string, unknown>).netIncome = "-5.00";
    await assert.rejects(as(legacyUser, () => restoreIncomeBackup(broken)), IncomeBackupValidationError);
    assert.equal((await as(legacyUser, () => getIncomeLedger())).months.length, 3);
  } finally {
    await prisma.user.deleteMany({ where: { id: legacyUser } });
  }
});

// O estado do usuário antes da spec 107, exportado em 05/11 (fora do Git): cada mês mantém o total de entradas.
const BEFORE_107 = "backups/recebimentos/estado-dev-antes-lancar-mes-2026-11-05.json";

test("o estado real de antes da spec 107 entra convertido com o mesmo total de entradas em cada mês", { skip: !isolated || !existsSync(BEFORE_107) }, async () => {
  const file = JSON.parse(readFileSync(BEFORE_107, "utf8")) as { tables: Record<string, Record<string, unknown>[]> };
  const cents = (value: unknown) => (value === null || value === undefined ? 0 : Math.round(Number(value) * 100));
  const expected = new Map(
    file.tables.incomeMonths.map((row) => [
      String(row.month).slice(0, 7),
      cents(row.netIncome) + cents(row.mealVoucher) + file.tables.incomeEntries.filter((entry) => entry.incomeMonthId === row.id).reduce((sum, entry) => sum + cents(entry.amount), 0),
    ]),
  );

  await as(other, () => restoreIncomeBackup(file));
  const ledger = await as(other, () => getIncomeLedger());
  assert.equal(ledger.months.length, expected.size);
  assert.deepEqual(
    ledger.months.map((entry) => [entry.month, monthTotals(entry).incomeCents]),
    [...expected].sort(([a], [b]) => a.localeCompare(b)),
  );
  // No máximo um holerite por mês leva o líquido (a regra da conversão).
  assert.equal(ledger.months.every((entry) => entry.payslips.filter((payslip) => payslip.netCents > 0).length <= 1), true);
});
