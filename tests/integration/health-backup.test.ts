import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import {
  exportHealthBackup,
  HealthBackupValidationError,
  previewHealthBackup,
  restoreHealthBackup,
} from "@/modules/health/application/health-backup";
import { createMedication, registerDoses } from "@/modules/health/application/health-editing";
import type { HealthBackupFile } from "@/modules/health/domain/health-backup-format";

// Spec 120, fase 4, no banco: o arquivo próprio da Saúde vai e volta exato, é estrito, não toca nas outras áreas e
// respeita a área ligada. Só roda no schema descartável `teste` (pnpm db:test-schema create teste).
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const NOW = new Date("2026-11-24T15:00:00Z");
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

before(async () => {
  if (!isolated) return;
  for (const [id, name] of [
    [owner, "dono"],
    [other, "outro com a Saúde"],
    [stranger, "sem a Saúde"],
  ]) {
    await prisma.user.create({ data: { id, name, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.createMany({
    data: [
      { userId: owner, module: "HEALTH" },
      { userId: owner, module: "INVESTMENTS" },
      { userId: owner, module: "FAMILY_EXPENSES" },
      { userId: other, module: "HEALTH" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
});

async function seed() {
  const alprazolam = (await as(owner, () => createMedication({ name: "Alprazolam", defaultDose: 250, unit: "MG" }))).id;
  const melatonina = (await as(owner, () => createMedication({ name: "Melatonina", defaultDose: 3000, unit: "MG" }))).id;
  await as(owner, () =>
    registerDoses(
      [
        { id: randomUUID(), medicationId: alprazolam, takenAt: new Date("2026-11-02T11:00:00Z"), reason: "Ansiedade" },
        { id: randomUUID(), medicationId: alprazolam, takenAt: new Date("2026-12-01T02:30:00Z"), amount: 125, reason: null },
        { id: randomUUID(), medicationId: melatonina, takenAt: new Date("2026-10-31T23:00:00Z"), reason: null },
      ],
      { now: new Date("2026-12-05T15:00:00Z") },
    ),
  );
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

test("sem a área ligada, exportar, conferir e restaurar são recusados", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => exportHealthBackup()), ModuleAccessError);
  await assert.rejects(as(stranger, () => previewHealthBackup({})), ModuleAccessError);
  await assert.rejects(as(stranger, () => restoreHealthBackup({})), ModuleAccessError);
  assert.equal(await prisma.medication.count({ where: { userId: stranger } }), 0);
});

test("ida e volta exata: o arquivo restaurado deixa as mesmas linhas, e repetir não duplica", { skip: !isolated }, async () => {
  await seed();
  const exported = await as(owner, () => exportHealthBackup(NOW));

  assert.equal(exported.format, "prumo-saude");
  assert.equal(exported.tables.medications.length, 2);
  assert.equal(exported.tables.medicationDoses.length, 3);
  assert.ok(exported.tables.medications.every((row) => !("userId" in row)), "sem o usuário no arquivo");
  assert.deepEqual(exported.tables.medications.map((row) => row.defaultDose).sort(), ["0.250", "3.000"]);

  // Muda o estado, restaura o arquivo e confere que voltou ao do arquivo.
  const extra = (await as(owner, () => createMedication({ name: "Extra", defaultDose: 1000, unit: "ML" }))).id;
  await as(owner, () => registerDoses([{ id: randomUUID(), medicationId: extra, takenAt: new Date("2026-11-03T10:00:00Z"), reason: null }], { now: NOW }));

  const counts = await as(owner, () => restoreHealthBackup(exported));
  assert.deepEqual(counts, { medications: 2, medicationDoses: 3 });
  await as(owner, () => restoreHealthBackup(exported));
  assert.equal(await prisma.medication.count({ where: { userId: owner } }), 2);
  assert.equal(await prisma.medicationDose.count({ where: { userId: owner } }), 3);

  const again = await as(owner, () => exportHealthBackup(NOW));
  assert.deepEqual(again.tables, exported.tables, "dados idênticos, ids e datas inclusive");

  const log = await prisma.backupImportLog.findMany({ where: { userId: owner, area: "health" } });
  assert.equal(log.length, 2, "uma linha do histórico por importação");
});

test("a conferência resume o arquivo ao lado dos dados atuais, sem gravar", { skip: !isolated }, async () => {
  const file = await as(owner, () => exportHealthBackup(NOW));
  const preview = await as(owner, () => previewHealthBackup(file));

  assert.deepEqual(preview.file, { medications: 2, medicationDoses: 3 });
  assert.deepEqual(preview.current, { medications: 2, medicationDoses: 3 });
  // A dose de 01/12 02:30Z é de 30/11 no relógio de São Paulo.
  assert.equal(preview.firstDay, "2026-10-31");
  assert.equal(preview.lastDay, "2026-11-30");
});

test("a conferência é estrita e nada é gravado quando o arquivo é recusado", { skip: !isolated }, async () => {
  const file = await as(owner, () => exportHealthBackup(NOW));
  const before = await prisma.medicationDose.count({ where: { userId: owner } });
  const bad = (change: (copy: HealthBackupFile) => void, pattern: RegExp) => {
    const copy = clone(file);
    change(copy);
    return assert.rejects(as(owner, () => restoreHealthBackup(copy)), (error: unknown) => error instanceof HealthBackupValidationError && pattern.test(error.message));
  };

  await bad((copy) => ((copy.tables as Record<string, unknown>).moduleGrants = [{ userId: stranger, module: "HEALTH" }]), /não conhece/);
  await bad((copy) => ((copy.tables.medications[0] as Record<string, unknown>).userId = stranger), /medications/);
  await bad((copy) => (copy.tables.medicationDoses[0].amount = "0.000"), /amount/);
  await bad((copy) => (copy.tables.medicationDoses[0].amount = "100000.000"), /amount/);
  await bad((copy) => (copy.tables.medicationDoses[0].amount = "1.2345"), /amount/);
  await bad((copy) => (copy.tables.medications[0].defaultDose = "-1"), /defaultDose/);
  await bad((copy) => (copy.tables.medications[0].unit = "KG"), /unit/);
  await bad((copy) => (copy.tables.medicationDoses[0].reason = "x".repeat(281)), /reason/);
  await bad((copy) => (copy.tables.medicationDoses[0].takenAt = "1999-12-31T10:00:00Z"), /takenAt/);
  await bad((copy) => (copy.tables.medicationDoses[0].medicationId = randomUUID()), /não existe/);
  await bad((copy) => (copy.tables.medicationDoses[1].id = copy.tables.medicationDoses[0].id), /repete ids/);
  // O arquivo vem ordenado por id (aleatório): o nome repetido é o do outro remédio, qualquer que seja a ordem.
  await bad((copy) => (copy.tables.medications[1].name = `  ${String(copy.tables.medications[0].name).toUpperCase()} `), /mesmo nome/);
  await bad((copy) => (copy.tables.medications[0].name = "x".repeat(61)), /name/);
  // As duas tabelas são obrigatórias, a data tem fuso e nunca é futura.
  await bad((copy) => delete (copy.tables as Record<string, unknown>).medicationDoses, /não traz a tabela medicationDoses/);
  await bad((copy) => delete (copy.tables as Record<string, unknown>).medications, /não traz a tabela medications/);
  await bad((copy) => (copy.tables.medicationDoses[0].takenAt = "2099-01-01T10:00:00.000Z"), /takenAt/);
  await bad((copy) => (copy.tables.medicationDoses[0].takenAt = "2026-11-01T10:00:00"), /takenAt/);
  await bad((copy) => ((copy as { version: number }).version = 2), /mais nova/);
  await bad((copy) => ((copy as { format: string }).format = "prumo-gastos-familiares"), /outra área/);
  await bad((copy) => ((copy as { format: string }).format = "outra-coisa"), /não é um backup de Saúde/);

  assert.equal(await prisma.medicationDose.count({ where: { userId: owner } }), before);
});

test("restaurar a Saúde não toca nas outras áreas nem nas áreas ligadas", { skip: !isolated }, async () => {
  const institution = await prisma.institution.create({ data: { userId: owner, name: "Banco", normalizedName: "banco" } });
  const contact = await prisma.familyContact.create({ data: { userId: owner, name: "Clara", normalizedName: "clara" } });
  const file = await as(owner, () => exportHealthBackup(NOW));

  await as(owner, () => restoreHealthBackup(file));
  assert.equal(await prisma.institution.count({ where: { id: institution.id } }), 1);
  assert.equal(await prisma.familyContact.count({ where: { id: contact.id } }), 1);
  assert.deepEqual(
    (await prisma.moduleGrant.findMany({ where: { userId: owner }, select: { module: true } })).map((grant) => grant.module).sort(),
    ["FAMILY_EXPENSES", "HEALTH", "INVESTMENTS"],
    "as áreas ligadas não mudam",
  );
});

test("ids que outro usuário já usa ganham ids novos, e os dois ficam com os dados", { skip: !isolated }, async () => {
  const file = await as(owner, () => exportHealthBackup(NOW));
  const counts = await as(other, () => restoreHealthBackup(file));

  assert.deepEqual(counts, { medications: 2, medicationDoses: 3 });
  const mine = await prisma.medication.findMany({ where: { userId: owner }, select: { id: true } });
  const theirs = await prisma.medication.findMany({ where: { userId: other }, select: { id: true } });
  assert.equal(theirs.length, 2);
  assert.equal(mine.some((a) => theirs.some((b) => b.id === a.id)), false, "nenhum id repetido entre usuários");
  assert.equal(await prisma.medicationDose.count({ where: { userId: owner } }), 3);

  const theirExport = await as(other, () => exportHealthBackup(NOW));
  assert.deepEqual(
    theirExport.tables.medicationDoses.map((row) => [row.takenAt, row.amount, row.reason]).sort(),
    file.tables.medicationDoses.map((row) => [row.takenAt, row.amount, row.reason]).sort(),
    "o conteúdo é o mesmo, só os ids mudaram",
  );
});

test("um arquivo vazio apaga só os dados de Saúde do usuário", { skip: !isolated }, async () => {
  const empty = { format: "prumo-saude", version: 1, exportedAt: NOW.toISOString(), tables: { medications: [], medicationDoses: [] } };
  await as(other, () => restoreHealthBackup(empty));

  assert.equal(await prisma.medication.count({ where: { userId: other } }), 0);
  assert.equal(await prisma.medicationDose.count({ where: { userId: other } }), 0);
  assert.equal(await prisma.medication.count({ where: { userId: owner } }), 2);
});
