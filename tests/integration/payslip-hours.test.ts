import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { getOvertimeView } from "@/modules/income/application/get-overtime-view";
import { createIncomeMonth, IncomeEditError } from "@/modules/income/application/income-editing";
import { saveOvertimeEntry } from "@/modules/income/application/overtime-editing";
import { savePayslipHours, type PayslipHoursInput } from "@/modules/income/application/payslip-hours";

// Specs 101 e 105: gravar as horas extras que um holerite lido pagou. Só roda no schema
// descartável `teste`; no `public` é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

before(async () => {
  if (!isolated) return;
  for (const [id, label] of [[owner, "dono"], [other, "outro com a área"], [stranger, "sem a área"]]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({ data: [{ userId: owner, module: "INCOME" }, { userId: other, module: "INCOME" }] });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
});

const declare = (month: string, startsOn: string, endsOn: string, weekday: number) =>
  saveOvertimeEntry({
    requestId: randomUUID(),
    attached: false,
    month,
    startsOn,
    endsOn,
    totals: { weekday, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 },
    compensated: 0,
    note: null,
    dayTypes: [],
    payments: [],
  });

const input = (overrides: Partial<PayslipHoursInput> = {}): PayslipHoursInput => ({
  paymentMonth: "2026-10",
  allocations: [
    { workMonth: "2026-03", lines: [{ kind: "OVERTIME_50", hours: 2800 }] },
    { workMonth: "2026-09", lines: [{ kind: "OVERTIME_75", hours: 1400 }] },
  ],
  hourRecords: [
    { kind: "NORMAL", hours: 20000, amountCents: 1000000 },
    { kind: "OVERTIME_75", hours: 1400, amountCents: 122500 },
  ],
  ...overrides,
});

const payments = async (userId: string) =>
  (await prisma.overtimePayment.findMany({ where: { userId }, include: { month: { select: { month: true } } }, orderBy: [{ month: { month: "asc" } }, { paymentMonth: "asc" }] })).map((row) => [
    row.month.month.toISOString().slice(0, 7),
    row.paymentMonth.toISOString().slice(0, 7),
    Number(row.hours50),
    Number(row.hours75),
    Number(row.hours100),
  ]);

test("grava a distribuição por mês, e a transcrição só quando o mês do holerite está em Recebimentos", { skip: !isolated }, async () => {
  await as(owner, () => declare("2026-03", "2026-02-21", "2026-03-21", 2800));
  await as(owner, () => declare("2026-09", "2026-08-22", "2026-09-21", 1400));

  // Sem o mês do holerite em Recebimentos, só os pagamentos entram.
  const first = await as(owner, () => savePayslipHours(input()));
  assert.deepEqual(first, { payments: 2, removed: 0, hourRecords: null });
  assert.deepEqual(await payments(owner), [["2026-03", "2026-10", 28, 0, 0], ["2026-09", "2026-10", 0, 14, 0]]);
  assert.equal(await prisma.incomeHourRecord.count({ where: { userId: owner } }), 0);

  // Com o mês, a transcrição entra e dá a hora normal exata (R$ 55,52).
  await as(owner, () =>
    createIncomeMonth({
      requestId: randomUUID(),
      month: "2026-10",
      values: { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null },
      payslips: [{ kind: "SALARY", label: null, employer: "EXEMPLO", startsOn: "2026-10-01", endsOn: "2026-10-31", grossCents: 1957721, netCents: 0, prorated: false, taxable: true }],
    }),
  );
  const second = await as(owner, () => savePayslipHours(input()));
  assert.deepEqual(second, { payments: 2, removed: 0, hourRecords: 2 });
  const records = await prisma.incomeHourRecord.findMany({ where: { userId: owner }, orderBy: { kind: "asc" } });
  assert.deepEqual(records.map((row) => [row.kind, Number(row.paidHours), Number(row.paidAmount)]), [["NORMAL", 200, 10000], ["OVERTIME_75", 14, 1225]]);

  // Ler o mesmo holerite de novo não duplica nada.
  assert.equal((await payments(owner)).length, 2);
  assert.equal(await prisma.incomeHourRecord.count({ where: { userId: owner } }), 2);

  // A conciliação enxerga os pagamentos: setembro pago no prazo, e março com atraso.
  const view = await as(owner, () => getOvertimeView(new Date("2026-11-04T12:00:00Z")));
  const march = view.months.find((month) => month.month === "2026-03")!;
  assert.deepEqual([march.paid, march.payments[0].timing], [2800, "late"]);
  assert.equal(view.months.find((month) => month.month === "2026-09")!.payments[0].timing, "onTime");
});

test("a distribuição confirmada substitui a anterior do mesmo holerite, sem mexer nos outros holerites", { skip: !isolated }, async () => {
  // Um pagamento de outro holerite no mesmo mês de trabalho não é tocado.
  await as(owner, () => savePayslipHours({ paymentMonth: "2026-11", allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 100 }] }], hourRecords: [] }));

  const replaced = await as(owner, () => savePayslipHours(input({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_75", hours: 1000 }, { kind: "OVERTIME_100", hours: 400 }] }] })));
  assert.deepEqual([replaced.payments, replaced.removed], [1, 1]);
  assert.deepEqual(await payments(owner), [["2026-09", "2026-10", 0, 10, 4], ["2026-09", "2026-11", 1, 0, 0]]);

  // Uma linha sem horas não grava pagamento, e a distribuição vazia remove o do holerite.
  const emptied = await as(owner, () => savePayslipHours(input({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_75", hours: 0 }] }], hourRecords: [] })));
  assert.deepEqual([emptied.payments, emptied.removed], [0, 1]);
  assert.deepEqual(await payments(owner), [["2026-09", "2026-11", 1, 0, 0]]);
});

test("recusa mês de trabalho não declarado ou posterior ao holerite, e dados fora das regras", { skip: !isolated }, async () => {
  const refused = (change: Partial<PayslipHoursInput>) => assert.rejects(as(owner, () => savePayslipHours(input(change))), IncomeEditError);
  const before = await payments(owner);

  await refused({ allocations: [{ workMonth: "2026-02", lines: [{ kind: "OVERTIME_50", hours: 100 }] }] });
  // O mês do próprio holerite vale (spec 105), mas só se foi declarado; um posterior a ele, nunca.
  await refused({ allocations: [{ workMonth: "2026-10", lines: [{ kind: "OVERTIME_50", hours: 100 }] }] });
  await refused({ allocations: [{ workMonth: "2026-11", lines: [{ kind: "OVERTIME_50", hours: 100 }] }] });
  await refused({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 100 }] }, { workMonth: "2026-09", lines: [{ kind: "OVERTIME_75", hours: 100 }] }] });
  await refused({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 100 }, { kind: "OVERTIME_50", hours: 100 }] }] });
  await refused({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: -1 }] }] });
  await refused({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 74401 }] }] });
  await refused({ hourRecords: [{ kind: "NORMAL", hours: 100, amountCents: 100 }, { kind: "NORMAL", hours: 100, amountCents: 100 }] });
  await refused({ hourRecords: [{ kind: "NORMAL", hours: 100, amountCents: -1 }] });
  await refused({ hourRecords: [{ kind: "NORMAL", hours: 74401, amountCents: 1 }] });

  // Nada mudou, nem as linhas que vinham antes da recusa na mesma chamada.
  assert.deepEqual(await payments(owner), before);
});

test("cada usuário só mexe nos próprios pagamentos, e sem a concessão nada é gravado", { skip: !isolated }, async () => {
  await assert.rejects(as(other, () => savePayslipHours(input())), IncomeEditError, "o outro não declarou os meses");
  await as(other, () => declare("2026-09", "2026-08-22", "2026-09-21", 1400));
  await as(other, () => savePayslipHours(input({ allocations: [{ workMonth: "2026-09", lines: [{ kind: "OVERTIME_50", hours: 1400 }] }], hourRecords: [] })));

  assert.equal(await prisma.overtimePayment.count({ where: { userId: other } }), 1);
  assert.equal(await prisma.overtimePayment.count({ where: { userId: owner } }), 1, "o do dono continua como estava");

  await assert.rejects(as(stranger, () => savePayslipHours(input())), ModuleAccessError);
  assert.equal(await prisma.overtimePayment.count({ where: { userId: stranger } }), 0);
});
