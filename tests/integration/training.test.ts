import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { fixedClock } from "@/core/clock";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser, scopedPrisma } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { handleRpcBody } from "@/modules/mcp/application/server";
import type { SourceActivity } from "@/modules/training/application/ports/training";
import { getTrainingView } from "@/modules/training/application/get-training-view";
import { exportTrainingBackup, previewTrainingBackup, restoreTrainingBackup, TrainingBackupValidationError } from "@/modules/training/application/training-backup";
import { makeSyncTraining } from "@/modules/training/composition/training";

import { InMemoryTrainingSource } from "../support/in-memory/training";

// Spec 144, no banco: a sincronização não duplica nem cruza usuários, e o backup vai e volta. Só no schema `teste`.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const NOW = "2026-12-21T12:00:00Z";
const reader = (userId: string) => ({
  connectionId: randomUUID(),
  userId,
  clientId: randomUUID(),
  clientName: "teste",
  scope: "leitura" as const,
});

async function summary(userId: string, args: unknown) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "resumo_treinos", arguments: args } }, reader(userId));
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  return { isError: result.isError === true, text: result.content[0].text };
}

const activity: SourceActivity = {
  externalId: "900",
  typeKey: "strength_training",
  name: "Força",
  startedAt: new Date("2026-12-20T23:30:00Z"),
  date: "2026-12-20",
  durationSeconds: 3600,
  distanceMeters: null,
  kcal: 400,
  avgHeartRate: 110,
  maxHeartRate: 150,
  zoneSeconds: [600, 1200, 900, 0, 0],
};
const source = () =>
  new InMemoryTrainingSource(
    [
      { date: "2026-12-20", totalKcal: 2800, activeKcal: 700, restingKcal: 2100, steps: 5000 },
      { date: "2026-12-21", totalKcal: 900, activeKcal: 100, restingKcal: 800, steps: 100 },
    ],
    [activity],
    [100, 120, 140, 160, 180],
  );
const sync = (userId: string, from = source()) => makeSyncTraining({ prisma: scopedPrisma(prisma, userId), source: from, clock: fixedClock(NOW) }).execute();

before(async () => {
  if (!isolated) return;
  for (const id of [owner, other, stranger]) await prisma.user.create({ data: { id, name: "treinos", email: `${id}@example.test` } });
  await prisma.moduleGrant.createMany({ data: [owner, other].map((userId) => ({ userId, module: "TRAINING" as const })) });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
});

test("sincronizar de novo altera sem duplicar, mantém o id e não toca em outro usuário", { skip: !isolated }, async () => {
  await sync(owner);
  await sync(other);
  const before = await scopedPrisma(prisma, owner).trainingActivity.findMany();
  const changed = source();
  changed.activities_ = [{ ...activity, kcal: 450 }];
  await sync(owner, changed);
  const after = await scopedPrisma(prisma, owner).trainingActivity.findMany();

  assert.equal(after.length, 1);
  assert.equal(after[0].id, before[0].id);
  assert.equal(after[0].kcal, 450);
  assert.equal(await scopedPrisma(prisma, owner).trainingDay.count(), 2);
  assert.equal((await scopedPrisma(prisma, other).trainingActivity.findFirst())?.kcal, 400);

  const view = await as(owner, () => getTrainingView({ now: new Date(NOW) }));
  assert.deepEqual(view.days.map((day) => day.complete), [true, false]);
  assert.equal(view.activities[0].time, "20:30");
  assert.equal(view.diets, null);
  assert.deepEqual(view.activities[0].zoneSeconds, [600, 1200, 900, 0, 0]);
  assert.deepEqual(view.zoneFloors, [100, 120, 140, 160, 180]);
});

test("sem a área, leitura, backup e MCP recusam", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => getTrainingView()), ModuleAccessError);
  await assert.rejects(as(stranger, () => exportTrainingBackup()), ModuleAccessError);
  assert.equal((await summary(stranger, {})).isError, true);
});

test("o MCP resume as semanas", { skip: !isolated }, async () => {
  const reply = await summary(owner, { de: "2026-12-14", ate: "2026-12-20" });
  assert.equal(reply.isError, false, reply.text);
  const weeks = (JSON.parse(reply.text) as { semanas: { gasto_kcal_por_dia: number; treinos: number }[] }).semanas;

  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].gasto_kcal_por_dia, 2800);
  assert.equal(weeks[0].treinos, 1);

  const zones = (JSON.parse(reply.text) as { zonas_cardiacas: { limites: string; minutos: number }[] }).zonas_cardiacas;
  assert.deepEqual([zones[1].limites, zones[1].minutos], ["120 a 139 bpm", 20]);
});

test("o backup vai e volta exato e recusa campo desconhecido", { skip: !isolated }, async () => {
  const file = JSON.parse(JSON.stringify(await as(owner, () => exportTrainingBackup(new Date(NOW)))));

  await scopedPrisma(prisma, owner).trainingActivity.deleteMany();
  assert.deepEqual((await as(owner, () => previewTrainingBackup(file))).file, { trainingDays: 2, trainingActivities: 1, trainingHeartZones: 1 });
  assert.deepEqual(await as(owner, () => restoreTrainingBackup(file)), { trainingDays: 2, trainingActivities: 1, trainingHeartZones: 1 });
  assert.deepEqual((await as(owner, () => exportTrainingBackup(new Date(NOW)))).tables, file.tables);
  await assert.rejects(as(owner, () => restoreTrainingBackup({ ...file, extra: 1 })), TrainingBackupValidationError);
  assert.equal(await scopedPrisma(prisma, other).trainingDay.count(), 2);
});

test("o arquivo da versão 1, de antes das zonas, continua entrando", { skip: !isolated }, async () => {
  const { tables, ...file } = JSON.parse(JSON.stringify(await as(owner, () => exportTrainingBackup(new Date(NOW)))));
  const old = {
    ...file,
    version: 1,
    tables: {
      trainingDays: tables.trainingDays,
      trainingActivities: tables.trainingActivities.map((row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith("zone")))),
    },
  };

  assert.deepEqual(await as(owner, () => restoreTrainingBackup(old)), { trainingDays: 2, trainingActivities: 1, trainingHeartZones: 0 });
  assert.equal((await as(owner, () => getTrainingView({ now: new Date(NOW) }))).activities[0].zoneSeconds, null);
});
