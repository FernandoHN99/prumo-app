import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { getOvertimeView } from "@/modules/income/application/get-overtime-view";
import {
  createIncomeMonth,
  deleteIncomeMonth,
  IncomeEditError,
  undoIncomeChange,
  updateIncomeMonth,
  type IncomeMonthInput,
} from "@/modules/income/application/income-editing";
import { deleteOvertimeMonth, saveOvertimeEntry } from "@/modules/income/application/overtime-editing";

// Spec 105: o recebimento paga as horas extras na mesma gravação do dinheiro. Só roda no
// schema descartável `teste`; no `public` é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const as = <T>(operation: () => Promise<T>) => runAsUser(owner, operation);

before(async () => {
  if (!isolated) return;
  await prisma.user.create({ data: { id: owner, name: "dono do recebimento", email: `${owner}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId: owner, module: "INCOME" } });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: owner } });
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
  });

const receipt = (month: string, overtime?: IncomeMonthInput["overtime"]): IncomeMonthInput & { requestId: string } => ({
  requestId: randomUUID(),
  month,
  values: { cardSpendCents: null, pixSpendCents: null, mealVoucherSpendCents: null },
  payslips: [{ kind: "SALARY", label: null, employer: "EXEMPLO", startsOn: `${month}-01`, endsOn: `${month}-28`, grossCents: 1130000, netCents: 950000, prorated: false, taxable: true }],
  ...(overtime ? { overtime } : {}),
});

const paid = (workMonth: string, kind: "OVERTIME_50" | "OVERTIME_75" | "OVERTIME_100", hours: number) => ({ workMonth, lines: [{ kind, hours }] });

const payments = async () =>
  (await prisma.overtimePayment.findMany({ where: { userId: owner }, include: { month: { select: { month: true } } }, orderBy: [{ month: { month: "asc" } }, { paymentMonth: "asc" }] })).map((row) => [
    row.month.month.toISOString().slice(0, 7),
    row.paymentMonth.toISOString().slice(0, 7),
    Number(row.hours50),
    Number(row.hours75),
    Number(row.hours100),
  ]);

const incomeMonths = async () => (await prisma.incomeMonth.findMany({ where: { userId: owner }, orderBy: { month: "asc" } })).map((row) => row.month.toISOString().slice(0, 7));

test("o dinheiro e as horas pagas entram juntos, com a transcrição do holerite", { skip: !isolated }, async () => {
  await as(() => declare("2027-03", "2027-02-21", "2027-03-20", 2800));
  await as(() => declare("2027-04", "2027-03-21", "2027-04-20", 1400));

  const overtime = {
    allocations: [paid("2027-03", "OVERTIME_50", 2800), paid("2027-04", "OVERTIME_75", 1400)],
    hourRecords: [{ kind: "NORMAL" as const, hours: 20000, amountCents: 1000000 }, { kind: "OVERTIME_75" as const, hours: 1400, amountCents: 122500 }],
  };
  const request = receipt("2027-05", overtime);
  await as(() => createIncomeMonth(request));

  assert.deepEqual(await incomeMonths(), ["2027-05"]);
  assert.deepEqual(await payments(), [["2027-03", "2027-05", 28, 0, 0], ["2027-04", "2027-05", 0, 14, 0]]);
  const records = await prisma.incomeHourRecord.findMany({ where: { userId: owner }, orderBy: { kind: "asc" } });
  assert.deepEqual(records.map((row) => [row.kind, Number(row.paidHours), Number(row.paidAmount)]), [["NORMAL", 200, 10000], ["OVERTIME_75", 14, 1225]]);

  // O mesmo pedido de novo não duplica nada.
  const again = await as(() => createIncomeMonth(request));
  assert.equal(again.repeated, true);
  assert.deepEqual(await incomeMonths(), ["2027-05"]);
  assert.equal((await payments()).length, 2);
});

test("horas pagas de um mês não declarado desfazem a gravação inteira, dinheiro incluído", { skip: !isolated }, async () => {
  const before = { months: await incomeMonths(), payments: await payments() };

  // Junho de trabalho nunca foi declarado: o recebimento de julho não nasce.
  await assert.rejects(as(() => createIncomeMonth(receipt("2027-07", { allocations: [paid("2027-06", "OVERTIME_50", 100)], hourRecords: [] }))), IncomeEditError);
  // Um mês de trabalho posterior ao recebimento também é recusado.
  await assert.rejects(as(() => createIncomeMonth(receipt("2027-03", { allocations: [paid("2027-04", "OVERTIME_50", 100)], hourRecords: [] }))), IncomeEditError);

  assert.deepEqual({ months: await incomeMonths(), payments: await payments() }, before);
});

test("o recebimento pode pagar o mês dele mesmo, desde que declarado", { skip: !isolated }, async () => {
  await as(() => createIncomeMonth(receipt("2027-04", { allocations: [paid("2027-04", "OVERTIME_100", 200)], hourRecords: [] })));
  assert.deepEqual((await payments()).filter(([work, payment]) => work === "2027-04" && payment === "2027-04"), [["2027-04", "2027-04", 0, 0, 2]]);

  const id = (await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2027-04-01T00:00:00Z") } })).id;
  await as(() => deleteIncomeMonth(id));
});

test("editar: sem `overtime` as horas ficam, com ele a distribuição troca inteira, e trocar o mês leva as horas", { skip: !isolated }, async () => {
  const id = (await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2027-05-01T00:00:00Z") } })).id;
  const base = await payments();

  // Só o dinheiro muda: as horas pagas continuam.
  await as(() => updateIncomeMonth(id, { ...receipt("2027-05"), values: { ...receipt("2027-05").values, cardSpendCents: 960000 } }));
  assert.deepEqual(await payments(), base);

  // A distribuição enviada substitui a anterior.
  await as(() => updateIncomeMonth(id, receipt("2027-05", { allocations: [paid("2027-03", "OVERTIME_50", 1000)], hourRecords: [] })));
  assert.deepEqual(await payments(), [["2027-03", "2027-05", 10, 0, 0]]);

  // Mudar a competência do recebimento leva as horas que ele pagou.
  await as(() => updateIncomeMonth(id, receipt("2027-06")));
  assert.deepEqual(await payments(), [["2027-03", "2027-06", 10, 0, 0]]);
  assert.deepEqual(await incomeMonths(), ["2027-06"]);

  // Horas pagas soltas (sem recebimento) no mês de destino barram a troca, sem perder nada.
  await as(() => createIncomeMonth(receipt("2027-08")));
  const august = (await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2027-08-01T00:00:00Z") } })).id;
  await as(() => updateIncomeMonth(august, receipt("2027-08", { allocations: [paid("2027-04", "OVERTIME_50", 100)], hourRecords: [] })));
  await prisma.incomeMonth.deleteMany({ where: { id: august } });
  assert.deepEqual((await payments()).map((row) => row[1]), ["2027-06", "2027-08"]);
  await assert.rejects(as(() => updateIncomeMonth(id, receipt("2027-08"))), IncomeEditError);
  assert.deepEqual((await payments()).map((row) => row[1]), ["2027-06", "2027-08"], "nada mudou");
  await prisma.overtimePayment.deleteMany({ where: { userId: owner, paymentMonth: new Date("2027-08-01T00:00:00Z") } });
});

test("excluir o recebimento leva as horas que ele pagou, e desfazer devolve as que ainda têm mês de trabalho", { skip: !isolated }, async () => {
  const id = (await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2027-06-01T00:00:00Z") } })).id;
  await as(() => updateIncomeMonth(id, receipt("2027-06", { allocations: [paid("2027-03", "OVERTIME_50", 1000), paid("2027-04", "OVERTIME_75", 400)], hourRecords: [] })));
  assert.equal((await payments()).length, 2);

  const removed = await as(() => deleteIncomeMonth(id));
  assert.deepEqual(await incomeMonths(), []);
  assert.deepEqual(await payments(), [], "as horas pagas saíram com o recebimento");

  await as(() => undoIncomeChange(removed.undoToken));
  assert.deepEqual(await incomeMonths(), ["2027-06"]);
  assert.deepEqual(await payments(), [["2027-03", "2027-06", 10, 0, 0], ["2027-04", "2027-06", 0, 4, 0]]);

  // Se o mês de trabalho foi excluído enquanto isso, o desfazer devolve o resto sem falhar.
  const again = await as(() => deleteIncomeMonth(id));
  const april = (await prisma.overtimeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2027-04-01T00:00:00Z") } })).id;
  await as(() => deleteOvertimeMonth(april));
  await as(() => undoIncomeChange(again.undoToken));
  assert.deepEqual(await incomeMonths(), ["2027-06"]);
  assert.deepEqual(await payments(), [["2027-03", "2027-06", 10, 0, 0]]);
});

test("declarar as horas não mexe nos pagamentos; só mandar `payments` os troca (spec 105)", { skip: !isolated }, async () => {
  const before = await payments();

  // Reabrir o mês de março e salvar a declaração sem `payments`: o recebimento de junho continua.
  const march = await prisma.overtimeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2027-03-01T00:00:00Z") } });
  await as(() =>
    saveOvertimeEntry({
      id: march.id,
      requestId: randomUUID(),
      attached: false,
      month: "2027-03",
      startsOn: "2027-02-21",
      endsOn: "2027-03-20",
      totals: { weekday: 3000, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 },
      compensated: 0,
      note: "revisado",
      dayTypes: [],
    }),
  );
  assert.deepEqual(await payments(), before);

  // A tela de Horas extras vê os pagamentos do recebimento, só para ler.
  const view = await as(() => getOvertimeView(new Date("2027-07-10T12:00:00Z")));
  const shown = view.months.find((month) => month.month === "2027-03")!;
  assert.deepEqual([shown.paid, shown.payments.map((payment) => payment.paymentMonth)], [1000, ["2027-06"]]);

  // Com `payments: []` (o fluxo antigo, ainda aceito pela camada de gravação) o mês fica sem pagamentos.
  await as(() =>
    saveOvertimeEntry({
      id: march.id,
      requestId: randomUUID(),
      attached: false,
      month: "2027-03",
      startsOn: "2027-02-21",
      endsOn: "2027-03-20",
      totals: { weekday: 3000, weekdayBeyond: 0, saturday: 0, sunday: 0, holiday: 0 },
      compensated: 0,
      note: "revisado",
      dayTypes: [],
      payments: [],
    }),
  );
  assert.deepEqual(await payments(), []);
});

test("pagar mais do que foi declarado é aceito e fica como pago além do declarado", { skip: !isolated }, async () => {
  await as(() => declare("2027-09", "2027-08-21", "2027-09-20", 1000));
  await as(() => createIncomeMonth(receipt("2027-10", { allocations: [paid("2027-09", "OVERTIME_50", 1500)], hourRecords: [] })));

  const view = await as(() => getOvertimeView(new Date("2027-11-10T12:00:00Z")));
  const september = view.months.find((month) => month.month === "2027-09")!;
  assert.deepEqual([september.payable, september.paid, september.open, september.overpaid, september.status], [1000, 1500, 0, 500, "PAID"]);

  // Pagar um pouco mais num segundo recebimento soma, e o excesso continua visível.
  await as(() => createIncomeMonth(receipt("2027-11", { allocations: [paid("2027-09", "OVERTIME_75", 100)], hourRecords: [] })));
  const again = (await as(() => getOvertimeView(new Date("2027-12-10T12:00:00Z")))).months.find((month) => month.month === "2027-09")!;
  assert.deepEqual([again.paid, again.overpaid], [1600, 600]);
});

test("sem mês declarado, o holerite lido guarda ao menos a transcrição dele, e nenhum pagamento", { skip: !isolated }, async () => {
  const before = await payments();

  await as(() =>
    createIncomeMonth(
      receipt("2000-01", {
        allocations: [],
        hourRecords: [{ kind: "NORMAL", hours: 20000, amountCents: 1000000 }, { kind: "OVERTIME_50", hours: 6900, amountCents: 517500 }],
      }),
    ),
  );

  assert.deepEqual(await payments(), before, "nenhuma hora paga é registrada sem mês declarado");
  const month = await prisma.incomeMonth.findFirstOrThrow({ where: { userId: owner, month: new Date("2000-01-01T00:00:00Z") } });
  const records = await prisma.incomeHourRecord.findMany({ where: { incomeMonthId: month.id }, orderBy: { kind: "asc" } });
  assert.deepEqual(records.map((row) => [row.kind, Number(row.paidHours), Number(row.paidAmount)]), [["NORMAL", 200, 10000], ["OVERTIME_50", 69, 5175]]);
});
