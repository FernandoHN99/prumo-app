import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { getHealthView } from "@/modules/health/application/get-health-view";
import {
  createMedication,
  deleteDoses,
  deleteMedication,
  HealthEditError,
  registerDoses,
  setMedicationArchived,
  updateDose,
  updateMedication,
} from "@/modules/health/application/health-editing";

// Spec 120, no banco: só roda no schema descartável `teste` (pnpm db:test-schema create teste). Na execução
// normal, em public, é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const NOW = new Date("2026-11-24T15:00:00Z"); // 12h em São Paulo

before(async () => {
  if (!isolated) return;
  for (const [id, label] of [
    [owner, "dono da Saúde"],
    [other, "outro com a Saúde"],
    [stranger, "só com Investimentos"],
  ]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({
    data: [
      { userId: owner, module: "HEALTH" },
      { userId: other, module: "HEALTH" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
});

const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const dose = (medicationId: string, takenAt: string, extra: { amount?: number; reason?: string | null; id?: string } = {}) => ({
  id: extra.id ?? randomUUID(),
  medicationId,
  amount: extra.amount,
  takenAt: new Date(takenAt),
  reason: extra.reason ?? null,
});

test("sem a concessão, leitura e gravação da Saúde são recusadas e nada é gravado", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => getHealthView({ now: NOW })), ModuleAccessError);
  await assert.rejects(as(stranger, () => createMedication({ name: "Alprazolam", defaultDose: 250, unit: "MG" })), ModuleAccessError);
  await assert.rejects(as(stranger, () => registerDoses([dose(randomUUID(), "2026-11-24T10:00:00Z")], { now: NOW })), ModuleAccessError);
  assert.equal(await prisma.medication.count({ where: { userId: stranger } }), 0);
});

let alprazolam = "";

test("o remédio nasce com a dose padrão e a unidade, e o nome é único sem caixa nem acento", { skip: !isolated }, async () => {
  alprazolam = (await as(owner, () => createMedication({ name: "  Alprazolam ", defaultDose: 250, unit: "MG" }))).id;

  const row = await prisma.medication.findUniqueOrThrow({ where: { id: alprazolam } });
  assert.equal(row.name, "Alprazolam");
  assert.equal(row.normalizedName, "alprazolam");
  assert.equal(row.defaultDose.toFixed(3), "0.250");
  assert.equal(row.userId, owner);

  await assert.rejects(
    as(owner, () => createMedication({ name: "ALPRAZOLAM", defaultDose: 500, unit: "MG" })),
    (error: unknown) => error instanceof HealthEditError && /já existe/i.test(error.message),
  );
  // Outro usuário pode ter um remédio de mesmo nome: o nome é único por usuário.
  await as(other, () => createMedication({ name: "Alprazolam", defaultDose: 500, unit: "MG" }));
  // Só as contas deste arquivo: o schema `teste` é compartilhado e outras contas podem ter o mesmo remédio.
  assert.equal(await prisma.medication.count({ where: { normalizedName: "alprazolam", userId: { in: [owner, other] } } }), 2);
});

test("registrar a dose: a padrão preenche, repetir o id não duplica, e a dose guarda o valor exato", { skip: !isolated }, async () => {
  const id = randomUUID();
  const first = await as(owner, () => registerDoses([dose(alprazolam, "2026-11-24T11:40:00Z", { id, reason: "Ansiedade antes da reunião" })], { now: NOW }));
  const again = await as(owner, () => registerDoses([dose(alprazolam, "2026-11-24T11:40:00Z", { id })], { now: NOW }));

  assert.deepEqual(first, { created: 1, repeated: 0 });
  assert.deepEqual(again, { created: 0, repeated: 1 });

  const row = await prisma.medicationDose.findUniqueOrThrow({ where: { id } });
  assert.equal(row.amount.toFixed(3), "0.250", "sem dose informada, vale a padrão do remédio");
  assert.equal(row.reason, "Ansiedade antes da reunião");
  assert.equal(row.takenAt.toISOString(), "2026-11-24T11:40:00.000Z");

  const half = await as(owner, () => registerDoses([dose(alprazolam, "2026-11-24T00:30:00Z", { amount: 125 })], { now: NOW }));
  assert.equal(half.created, 1);
  assert.equal((await prisma.medicationDose.findFirstOrThrow({ where: { takenAt: new Date("2026-11-24T00:30:00Z"), userId: owner } })).amount.toFixed(3), "0.125");
});

test("dose no futuro, remédio inexistente e remédio arquivado são recusados, e o lote é tudo ou nada", { skip: !isolated }, async () => {
  const before = await prisma.medicationDose.count({ where: { userId: owner } });

  await assert.rejects(
    as(owner, () => registerDoses([dose(alprazolam, "2026-11-24T20:00:00Z")], { now: NOW })),
    (error: unknown) => error instanceof HealthEditError && /futuro/.test(error.message),
  );
  // Dentro dos cinco minutos de tolerância do relógio, passa.
  await as(owner, () => registerDoses([dose(alprazolam, "2026-11-24T15:03:00Z")], { now: NOW }));
  await assert.rejects(as(owner, () => registerDoses([dose(randomUUID(), "2026-11-24T10:00:00Z")], { now: NOW })), HealthEditError);
  await assert.rejects(as(owner, () => registerDoses([dose(alprazolam, "1999-12-31T10:00:00Z")], { now: NOW })), HealthEditError);

  // Um lote com uma dose inválida não grava nenhuma das outras.
  await assert.rejects(
    as(owner, () => registerDoses([dose(alprazolam, "2026-11-20T10:00:00Z"), dose(alprazolam, "2026-11-30T10:00:00Z")], { now: NOW })),
    HealthEditError,
  );
  assert.equal(await prisma.medicationDose.count({ where: { userId: owner } }), before + 1);

  const spare = (await as(owner, () => createMedication({ name: "Melatonina", defaultDose: 3000, unit: "MG" }))).id;
  await as(owner, () => setMedicationArchived(spare, true, NOW));
  await assert.rejects(
    as(owner, () => registerDoses([dose(spare, "2026-11-24T10:00:00Z")], { now: NOW })),
    (error: unknown) => error instanceof HealthEditError && /arquivado/.test(error.message),
  );
  await as(owner, () => setMedicationArchived(spare, false));
  await as(owner, () => registerDoses([dose(spare, "2026-11-24T10:00:00Z")], { now: NOW }));
});

test("o histórico do mês, os cards e a virada de dia pelo relógio de São Paulo", { skip: !isolated }, async () => {
  const ana = (await as(owner, () => createMedication({ name: "Teste do mês", defaultDose: 500, unit: "MG" }))).id;
  await as(owner, () =>
    registerDoses(
      [
        dose(ana, "2026-10-31T23:00:00Z"), // 31/10 20:00
        dose(ana, "2026-11-02T11:00:00Z"), // 02/11 08:00
        dose(ana, "2026-11-02T23:00:00Z", { amount: 250 }), // 02/11 20:00
        dose(ana, "2026-12-01T02:30:00Z", { reason: "Madrugada" }), // 30/11 23:30 (em UTC já é dezembro)
      ],
      { now: new Date("2026-12-05T15:00:00Z") },
    ),
  );

  const view = await as(owner, () => getHealthView({ medicationId: ana, competences: ["2026-11"], now: new Date("2026-12-05T15:00:00Z") }));

  assert.equal(view.selected?.id, ana);
  assert.deepEqual(view.selection, ["2026-11"]);
  assert.equal(view.summary?.count, 3);
  assert.equal(view.summary?.totalMilli, 1250);
  assert.equal(view.summary?.daysWithDose, 2);
  assert.equal(view.summary?.granularity, "day");
  assert.equal(view.previous?.count, 1, "o mês anterior: a dose de 31/10");
  assert.equal(view.previous?.totalMilli, 500);
  assert.equal(view.lastTakenAt, "2026-12-01T02:30:00.000Z");
  assert.deepEqual(view.history.days.map((day) => [day.day, day.count]), [["2026-11-30", 1], ["2026-11-02", 2]]);
  assert.equal(view.history.total, 3);

  const year = await as(owner, () => getHealthView({ medicationId: ana, competences: ["2026-10", "2026-11"], now: new Date("2026-12-05T15:00:00Z") }));
  assert.equal(year.summary?.granularity, "month");
  assert.equal(year.summary?.count, 4);
  assert.equal(year.previous, null);

  const limited = await as(owner, () => getHealthView({ medicationId: ana, competences: ["2026-11"], historyLimit: 1, now: new Date("2026-12-05T15:00:00Z") }));
  assert.equal(limited.history.shown, 1);
  assert.equal(limited.history.total, 3);
});

test("sem remédio escolhido a tela abre no primeiro ativo, e arquivados ficam fora da escolha automática", { skip: !isolated }, async () => {
  const view = await as(owner, () => getHealthView({ now: NOW }));

  assert.equal(view.selected?.name, "Alprazolam", "ordem alfabética: Alprazolam vem antes de Melatonina e Teste do mês");
  assert.deepEqual(view.selection, ["2026-11"]);
  assert.equal(view.today, "2026-11-24");
});

test("cada usuário só enxerga e altera o que é dele", { skip: !isolated }, async () => {
  const mine = await as(owner, () => getHealthView({ now: NOW }));
  const theirs = await as(other, () => getHealthView({ now: NOW }));

  assert.equal(theirs.medications.length, 1);
  assert.equal(theirs.summary?.count, 0);
  assert.equal(mine.medications.some((medication) => medication.id === theirs.medications[0].id), false);

  // Registrar numa remédio de outro usuário não acha o remédio e não grava nada.
  const count = await prisma.medicationDose.count();
  await assert.rejects(as(other, () => registerDoses([dose(alprazolam, "2026-11-24T10:00:00Z")], { now: NOW })), HealthEditError);
  await assert.rejects(as(other, () => updateMedication(alprazolam, { name: "Roubado", defaultDose: 1, unit: "MG" })), HealthEditError);
  await assert.rejects(as(other, () => setMedicationArchived(alprazolam, true)), HealthEditError);
  await assert.rejects(as(other, () => deleteMedication(alprazolam)), HealthEditError);
  assert.equal(await prisma.medicationDose.count(), count);
  assert.equal((await prisma.medication.findUniqueOrThrow({ where: { id: alprazolam } })).name, "Alprazolam");

  // Corrigir ou apagar a dose de outro usuário também não alcança.
  const target = await prisma.medicationDose.findFirstOrThrow({ where: { userId: owner, medicationId: alprazolam } });
  await assert.rejects(as(other, () => updateDose(target.id, { amount: 1, takenAt: new Date("2026-11-01T10:00:00Z"), reason: null }, { now: NOW })), HealthEditError);
  await assert.rejects(as(other, () => deleteDoses([target.id])), HealthEditError);
  assert.equal(await prisma.medicationDose.count({ where: { id: target.id } }), 1);
});

test("o banco recusa a dose de um remédio de outro usuário (chave composta com o dono)", { skip: !isolated }, async () => {
  const theirs = (await prisma.medication.findFirstOrThrow({ where: { userId: other } })).id;

  await assert.rejects(
    prisma.medicationDose.create({
      data: { id: randomUUID(), userId: owner, medicationId: theirs, takenAt: new Date("2026-11-01T10:00:00Z"), amount: "0.250" },
    }),
  );
});

test("o banco recusa dose zero, dose acima de 99.999, motivo longo e nome em branco", { skip: !isolated }, async () => {
  const base = { id: randomUUID(), userId: owner, medicationId: alprazolam, takenAt: new Date("2026-11-01T10:00:00Z") };

  await assert.rejects(prisma.medicationDose.create({ data: { ...base, amount: "0.000" } }));
  await assert.rejects(prisma.medicationDose.create({ data: { ...base, id: randomUUID(), amount: "100000.000" } }));
  await assert.rejects(prisma.medicationDose.create({ data: { ...base, id: randomUUID(), amount: "0.250", reason: "x".repeat(281) } }));
  await assert.rejects(prisma.medication.create({ data: { userId: owner, name: "  ", normalizedName: "x", defaultDose: "1.000", unit: "MG" } }));
  await assert.rejects(prisma.medication.create({ data: { userId: owner, name: "Zero", normalizedName: "zero", defaultDose: "0.000", unit: "MG" } }));
});

test("corrigir e apagar doses; apagar é tudo ou nada", { skip: !isolated }, async () => {
  const id = randomUUID();
  await as(owner, () => registerDoses([dose(alprazolam, "2026-11-10T10:00:00Z", { id })], { now: NOW }));

  await as(owner, () => updateDose(id, { amount: 500, takenAt: new Date("2026-11-10T12:15:00Z"), reason: "Corrigida" }, { now: NOW }));
  const row = await prisma.medicationDose.findUniqueOrThrow({ where: { id } });
  assert.equal(row.amount.toFixed(3), "0.500");
  assert.equal(row.reason, "Corrigida");
  assert.equal(row.takenAt.toISOString(), "2026-11-10T12:15:00.000Z");
  await assert.rejects(as(owner, () => updateDose(id, { amount: 500, takenAt: new Date("2026-12-31T12:00:00Z"), reason: null }, { now: NOW })), HealthEditError);

  await assert.rejects(as(owner, () => deleteDoses([id, randomUUID()])), HealthEditError);
  assert.equal(await prisma.medicationDose.count({ where: { id } }), 1, "uma dose inexistente na lista cancela o lote");
  assert.equal(await as(owner, () => deleteDoses([id])), 1);
  assert.equal(await prisma.medicationDose.count({ where: { id } }), 0);
});

test("a unidade trava na primeira dose, remédio com doses só se arquiva, e sem doses se exclui", { skip: !isolated }, async () => {
  await as(owner, () => updateMedication(alprazolam, { name: "Alprazolam", defaultDose: 500, unit: "MG" }));
  assert.equal((await prisma.medication.findUniqueOrThrow({ where: { id: alprazolam } })).defaultDose.toFixed(3), "0.500");
  // A dose padrão nova não mexe nas doses já registradas.
  assert.equal(
    (await prisma.medicationDose.findFirstOrThrow({ where: { medicationId: alprazolam, takenAt: new Date("2026-11-24T11:40:00Z") } })).amount.toFixed(3),
    "0.250",
  );

  await assert.rejects(
    as(owner, () => updateMedication(alprazolam, { name: "Alprazolam", defaultDose: 500, unit: "MCG" })),
    (error: unknown) => error instanceof HealthEditError && /unidade/.test(error.message),
  );
  await assert.rejects(
    as(owner, () => deleteMedication(alprazolam)),
    (error: unknown) => error instanceof HealthEditError && /arquive/i.test(error.message),
  );

  // Renomear para o nome de outro remédio do mesmo usuário é recusado.
  await assert.rejects(as(owner, () => updateMedication(alprazolam, { name: "melatonina", defaultDose: 500, unit: "MG" })), HealthEditError);

  const empty = (await as(owner, () => createMedication({ name: "Sem doses", defaultDose: 1000, unit: "UNITS" }))).id;
  await as(owner, () => updateMedication(empty, { name: "Sem doses", defaultDose: 1000, unit: "ML" }));
  await as(owner, () => deleteMedication(empty));
  assert.equal(await prisma.medication.count({ where: { id: empty } }), 0);
});
