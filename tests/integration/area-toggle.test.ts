import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { assertModuleAccess, ModuleAccessError } from "@/modules/access/application/module-access";
import { setAreaEnabled } from "@/modules/access/application/area-settings";
import { grantDefaultAreas } from "@/modules/access/application/default-areas";
import { getPortfolioMonths } from "@/modules/portfolio/application/get-portfolio-months";
import { getFamilyDb } from "@/modules/family-expenses/application/family-db";

// Spec 121, no banco: o usuário liga e desliga as áreas; desligar esconde sem apagar, e cada conta só mexe nas
// próprias linhas. Só roda no schema descartável `teste` (pnpm db:test-schema create teste).
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const ana = randomUUID();
const beto = randomUUID();
const as = <T>(userId: string, operation: () => Promise<T>) => runAsUser(userId, operation);
const modulesOf = async (userId: string) =>
  (await prisma.moduleGrant.findMany({ where: { userId }, select: { module: true } })).map((grant) => grant.module).sort();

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
  await prisma.$disconnect();
});

test("conta nova nasce com Investimentos, CLT × PJ e a calculadora de dieta, e repetir não duplica", { skip: !isolated }, async () => {
  await grantDefaultAreas(ana);
  await grantDefaultAreas(ana);

  assert.deepEqual(await modulesOf(ana), ["CLT_PJ", "DIET_CALCULATOR", "INVESTMENTS"]);
});

test("ligar e desligar vale na chamada seguinte e é do próprio usuário", { skip: !isolated }, async () => {
  await assert.rejects(as(ana, () => assertModuleAccess("HEALTH")), ModuleAccessError);

  await as(ana, () => setAreaEnabled("HEALTH", true));
  await as(ana, () => setAreaEnabled("HEALTH", true));
  assert.equal(await as(ana, () => assertModuleAccess("HEALTH")), ana);
  assert.deepEqual(await modulesOf(ana), ["CLT_PJ", "DIET_CALCULATOR", "HEALTH", "INVESTMENTS"]);
  // A escolha de uma conta não mexe na outra.
  assert.deepEqual(await modulesOf(beto), []);
  await assert.rejects(as(beto, () => assertModuleAccess("HEALTH")), ModuleAccessError);

  await as(ana, () => setAreaEnabled("HEALTH", false));
  await as(ana, () => setAreaEnabled("HEALTH", false));
  await assert.rejects(as(ana, () => assertModuleAccess("HEALTH")), ModuleAccessError);
  assert.deepEqual(await modulesOf(ana), ["CLT_PJ", "DIET_CALCULATOR", "INVESTMENTS"]);
});

test("sem Investimentos a carteira não abre, e os dados continuam guardados para quando voltar", { skip: !isolated }, async () => {
  await prisma.portfolioMonth.create({ data: { userId: ana, referenceDate: new Date("2026-11-01"), status: "DRAFT" } });
  assert.equal((await as(ana, () => getPortfolioMonths())).length, 1);

  await as(ana, () => setAreaEnabled("INVESTMENTS", false));
  await assert.rejects(as(ana, () => getPortfolioMonths()), ModuleAccessError);
  assert.equal(await prisma.portfolioMonth.count({ where: { userId: ana } }), 1, "desligar não apaga");

  await as(ana, () => setAreaEnabled("INVESTMENTS", true));
  assert.equal((await as(ana, () => getPortfolioMonths())).length, 1);
});

test("a área de Gastos familiares só abre depois de ligada, e desligar mantém os dados", { skip: !isolated }, async () => {
  await assert.rejects(as(beto, () => getFamilyDb()), ModuleAccessError);

  await as(beto, () => setAreaEnabled("FAMILY_EXPENSES", true));
  const db = await as(beto, () => getFamilyDb());
  await db.familyContact.create({ data: { userId: beto, name: "Clara", normalizedName: "clara" } });

  await as(beto, () => setAreaEnabled("FAMILY_EXPENSES", false));
  await assert.rejects(as(beto, () => getFamilyDb()), ModuleAccessError);
  assert.equal(await prisma.familyContact.count({ where: { userId: beto } }), 1);
});
