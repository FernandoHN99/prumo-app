import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { assertModuleAccess, ModuleAccessError } from "@/modules/access/application/module-access";
import { getFamilyDb } from "@/modules/family-expenses/application/family-db";
import { getIncomeDb } from "@/modules/income/application/income-db";
import { getPensionDb } from "@/modules/pension/application/pension-db";

// Spec 119: a conferência da concessão lê o banco a cada chamada fora da renderização (MCP, roteiros, rotas de API),
// e só dentro de um pedido de tela o cache do React a guarda. Aqui, fora da renderização: uma concessão revogada
// vale na chamada seguinte, e uma concessão não abre outra área. Só roda no schema descartável `teste`
// (pnpm db:test-schema create teste).
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const member = randomUUID();
const stranger = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);

before(async () => {
  if (!isolated) return;
  for (const [id, label] of [
    [member, "membro com Recebimentos"],
    [stranger, "sem nenhuma área"],
  ]) {
    await prisma.user.create({ data: { id, name: label, email: `${id}@example.test` } });
  }
  await prisma.moduleGrant.create({ data: { userId: member, module: "INCOME" } });
});

after(async () => {
  if (!isolated) return;
  await prisma.user.deleteMany({ where: { id: { in: [member, stranger] } } });
  await prisma.$disconnect();
});

test("a conferência devolve o usuário da operação com a concessão e recusa sem ela", { skip: !isolated }, async () => {
  assert.equal(await as(member, () => assertModuleAccess("INCOME")), member);
  await assert.rejects(as(stranger, () => assertModuleAccess("INCOME")), ModuleAccessError);
});

test("a concessão de uma área não abre as outras", { skip: !isolated }, async () => {
  await assert.rejects(as(member, () => assertModuleAccess("FAMILY_EXPENSES")), ModuleAccessError);
  await assert.rejects(as(member, () => assertModuleAccess("PENSION")), ModuleAccessError);
  await assert.rejects(as(member, () => getFamilyDb()), ModuleAccessError);
  await assert.rejects(as(member, () => getPensionDb()), ModuleAccessError);
  assert.ok(await as(member, () => getIncomeDb()));
});

test("fora da renderização nada fica guardado: a concessão revogada vale na chamada seguinte", { skip: !isolated }, async () => {
  assert.equal(await as(member, () => assertModuleAccess("INCOME")), member);

  await prisma.moduleGrant.deleteMany({ where: { userId: member, module: "INCOME" } });
  await assert.rejects(as(member, () => assertModuleAccess("INCOME")), ModuleAccessError);
  await assert.rejects(as(member, () => getIncomeDb()), ModuleAccessError);

  await prisma.moduleGrant.create({ data: { userId: member, module: "INCOME" } });
  assert.equal(await as(member, () => assertModuleAccess("INCOME")), member);
});

test("a concessão de um usuário não vale para outro, nem na mesma chamada", { skip: !isolated }, async () => {
  const [forMember, forStranger] = await Promise.allSettled([
    as(member, () => assertModuleAccess("INCOME")),
    as(stranger, () => assertModuleAccess("INCOME")),
  ]);

  assert.equal(forMember.status, "fulfilled");
  assert.equal(forStranger.status, "rejected");
  assert.ok(forStranger.status === "rejected" && forStranger.reason instanceof ModuleAccessError);
});
