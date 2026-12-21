import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";

// Spec 122, no banco: a marca de mudança de cada usuário sobe a cada gravação nas tabelas de dados dele, por gatilhos, e
// toda tabela com `user_id` tem o gatilho (ou está na lista de exceções). Só roda no schema descartável `teste`.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const ana = randomUUID();
const beto = randomUUID();

/** As tabelas com `user_id` que não são dados do usuário, e por isso ficam sem o gatilho (migração live_change_marks). */
const WITHOUT_TRIGGER = new Set([
  "sessions",
  "auth_accounts",
  "mcp_connections",
  "mcp_authorization_codes",
  "role_grants",
  "portfolio_undo_entries",
  "document_extractions",
  "user_change_marks",
]);

const versionOf = async (userId: string) => (await prisma.userChangeMark.findUnique({ where: { userId } }))?.version ?? BigInt(0);

before(async () => {
  if (!isolated) return;
  for (const [id, name] of [
    [ana, "Ana"],
    [beto, "Beto"],
  ]) {
    await prisma.user.create({ data: { id, name, email: `${id}@example.test` } });
  }
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [ana, beto] } } });
  await prisma.userChangeMark.deleteMany({ where: { userId: { in: [ana, beto] } } });
  await prisma.$disconnect();
});

test("toda tabela com user_id tem o gatilho da marca, salvo as exceções que não são dados", { skip: !isolated }, async () => {
  const rows = await prisma.$queryRaw<{ table_name: string; has_trigger: boolean }[]>`
    SELECT c.table_name,
           EXISTS (
             SELECT 1 FROM pg_trigger tg
             JOIN pg_class cl ON cl.oid = tg.tgrelid
             JOIN pg_namespace ns ON ns.oid = cl.relnamespace
             WHERE tg.tgname = 'touch_user_change' AND cl.relname = c.table_name AND ns.nspname = current_schema()
           ) AS has_trigger
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = current_schema() AND c.column_name = 'user_id'
    ORDER BY c.table_name`;

  assert.ok(rows.length > 20, "o catálogo do banco foi lido");
  assert.deepEqual(
    rows.filter((row) => !row.has_trigger && !WITHOUT_TRIGGER.has(row.table_name)).map((row) => row.table_name),
    [],
    "tabela nova com user_id precisa do gatilho touch_user_change (veja a migração live_change_marks) ou de entrada em WITHOUT_TRIGGER",
  );
  assert.deepEqual(
    rows.filter((row) => row.has_trigger && WITHOUT_TRIGGER.has(row.table_name)).map((row) => row.table_name),
    [],
    "as exceções não levam o gatilho",
  );
});

test("inserir, alterar e apagar sobem a marca só do dono", { skip: !isolated }, async () => {
  const before = await versionOf(ana);
  const otherBefore = await versionOf(beto);

  const medication = await prisma.medication.create({
    data: { userId: ana, name: "Marca", normalizedName: "marca", defaultDose: "1.000", unit: "MG" },
  });
  const afterInsert = await versionOf(ana);
  assert.ok(afterInsert > before, "inserir sobe");

  await prisma.medication.update({ where: { id: medication.id }, data: { name: "Marca 2", normalizedName: "marca 2" } });
  const afterUpdate = await versionOf(ana);
  assert.ok(afterUpdate > afterInsert, "alterar sobe");

  await prisma.medication.delete({ where: { id: medication.id } });
  assert.ok((await versionOf(ana)) > afterUpdate, "apagar sobe");
  assert.equal(await versionOf(beto), otherBefore, "a marca de outro usuário não muda");
});

test("ligar ou desligar uma área também sobe a marca, para o menu dos outros aparelhos mudar", { skip: !isolated }, async () => {
  const before = await versionOf(beto);
  await prisma.moduleGrant.create({ data: { userId: beto, module: "HEALTH" } });
  const afterOn = await versionOf(beto);
  await prisma.moduleGrant.deleteMany({ where: { userId: beto, module: "HEALTH" } });

  assert.ok(afterOn > before);
  assert.ok((await versionOf(beto)) > afterOn);
});

test("uma gravação em lote sobe a marca e não atrapalha a exclusão do usuário em cascata", { skip: !isolated }, async () => {
  const temp = randomUUID();
  await prisma.user.create({ data: { id: temp, name: "Temp", email: `${temp}@example.test` } });
  await prisma.institution.createMany({
    data: Array.from({ length: 50 }, (_, index) => ({ userId: temp, name: `Banco ${index}`, normalizedName: `banco ${index}` })),
  });
  assert.ok((await versionOf(temp)) >= BigInt(1));

  // A exclusão em cascata dispara o gatilho das tabelas filhas depois de o usuário sumir: não pode falhar.
  await prisma.user.delete({ where: { id: temp } });
  assert.equal(await prisma.institution.count({ where: { userId: temp } }), 0);
  await prisma.userChangeMark.deleteMany({ where: { userId: temp } });
});
