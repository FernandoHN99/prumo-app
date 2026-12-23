import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { fixedClock } from "@/core/clock";
import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser, scopedPrisma } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { getRecoveryView } from "@/modules/recovery/application/get-recovery-view";
import { exportRecoveryBackup, previewRecoveryBackup, RecoveryBackupValidationError, restoreRecoveryBackup } from "@/modules/recovery/application/recovery-backup";
import { makeSyncRecovery } from "@/modules/recovery/composition/recovery";
import type { RecoveryDayRecord } from "@/modules/recovery/domain/recovery";

// Spec 147, no banco: não duplica, não cruza usuários, não apaga o que a fonte deixou de mandar. Só no schema `teste`.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const owner = randomUUID();
const other = randomUUID();
const stranger = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const NOW = "2026-12-21T12:00:00Z";

const base: RecoveryDayRecord = {
  date: "2026-12-20",
  sleepSeconds: 27000,
  sleepScore: 80,
  hrvMs: 42,
  hrvLowMs: 38,
  hrvHighMs: 50,
  restingHeartRate: 55,
  minHeartRate: 50,
  maxHeartRate: 130,
  stress: 30,
  wakeBattery: 75,
};
const days = [base, { ...base, date: "2026-12-21", hrvMs: 40 }];
const sync = (userId: string, found = days) =>
  makeSyncRecovery({ prisma: scopedPrisma(prisma, userId), source: { firstDay: async () => "2026-12-20", days: async () => found }, clock: fixedClock(NOW) }).execute();

async function summary(userId: string, args: unknown) {
  const caller = { connectionId: randomUUID(), userId, clientId: randomUUID(), clientName: "teste", scope: "leitura" as const };
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "resumo_recuperacao", arguments: args } }, caller);
  const result = (outcome as { body: { result: { content: { text: string }[]; isError?: boolean } } }).body.result;
  return { isError: result.isError === true, text: result.content[0].text };
}

before(async () => {
  if (!isolated) return;
  for (const id of [owner, other, stranger]) await prisma.user.create({ data: { id, name: "recuperação", email: `${id}@example.test` } });
  await prisma.moduleGrant.createMany({ data: [owner, other].map((userId) => ({ userId, module: "RECOVERY" as const })) });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [owner, other, stranger] } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: [owner, other, stranger] } } });
  await prisma.$disconnect();
});

test("sincronizar de novo não duplica, não apaga o que veio nulo nem toca em outro usuário", { skip: !isolated }, async () => {
  await sync(owner);
  await sync(other);
  await sync(owner, [{ ...base, hrvMs: 44, sleepScore: null }]);

  const view = await as(owner, () => getRecoveryView({ now: new Date(NOW) }));
  assert.equal(view.days.length, 2);
  assert.deepEqual([view.days[0].hrvMs, view.days[0].sleepScore, view.days[0].stress], [44, 80, 30]);
  assert.deepEqual([view.days[1].stress, view.days[1].maxHeartRate, view.days[1].restingHeartRate], [null, null, 55]);
  assert.deepEqual(view.covered, { from: "2026-12-20", to: "2026-12-21" });
  assert.equal((await as(other, () => getRecoveryView({ now: new Date(NOW) }))).days[0].hrvMs, 42);
});

test("sem a área, leitura, backup e MCP recusam", { skip: !isolated }, async () => {
  await assert.rejects(as(stranger, () => getRecoveryView()), ModuleAccessError);
  await assert.rejects(as(stranger, () => exportRecoveryBackup()), ModuleAccessError);
  assert.equal((await summary(stranger, {})).isError, true);
});

test("o MCP traz a média do período, o último valor, a faixa e as semanas", { skip: !isolated }, async () => {
  const reply = await summary(owner, {});
  assert.equal(reply.isError, false, reply.text);
  const { medias_do_periodo: averages, ultimo_valor: latest, semanas: weeks } = JSON.parse(reply.text);

  assert.deepEqual(averages.hrv_ms, { media: 42, media_periodo_anterior: null, menor: 40, maior: 44, dias_com_dado: 2 });
  assert.deepEqual(latest.sono_horas, { data: "2026-12-21", valor: 7.5, media_7_dias: 7.5, nota: 80 });
  assert.deepEqual(latest.hrv_ms, { data: "2026-12-21", valor: 40, media_7_dias: 42, faixa_normal_ms: [38, 50], hrv_posicao: "na faixa" });
  assert.equal(latest.estresse.data, "2026-12-20");
  assert.deepEqual(weeks.map((week: { segunda: string }) => week.segunda), ["2026-12-14", "2026-12-21"]);
});

test("o backup vai e volta exato e recusa dia repetido e campo desconhecido", { skip: !isolated }, async () => {
  const file = JSON.parse(JSON.stringify(await as(owner, () => exportRecoveryBackup(new Date(NOW)))));

  await scopedPrisma(prisma, owner).recoveryDay.deleteMany();
  assert.deepEqual((await as(owner, () => previewRecoveryBackup(file))).file, { recoveryDays: 2 });
  assert.deepEqual(await as(owner, () => restoreRecoveryBackup(file)), { recoveryDays: 2 });
  assert.deepEqual((await as(owner, () => exportRecoveryBackup(new Date(NOW)))).tables, file.tables);

  const [first] = file.tables.recoveryDays;
  await assert.rejects(as(owner, () => restoreRecoveryBackup({ ...file, tables: { recoveryDays: [first, first] } })), RecoveryBackupValidationError);
  await assert.rejects(as(owner, () => restoreRecoveryBackup({ ...file, extra: 1 })), RecoveryBackupValidationError);
  assert.equal(await scopedPrisma(prisma, other).recoveryDay.count(), 2);
});
