import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { exportBackup, restoreBackup } from "@/modules/backup/application/backup";
import { listBackupImports } from "@/modules/backup/application/backup-history";
import { backupAreaOf } from "@/modules/backup/domain/full-backup-format";
import { exportDietBackup, restoreDietBackup } from "@/modules/diet/application/diet-backup";
import { exportIncomeBackup, restoreIncomeBackup } from "@/modules/income/application/income-backup";

// Spec 145, no banco: trocar um grupo deixa as tabelas dos outros idênticas, linha a linha, a partir de um arquivo completo
// ou de um parcial, e um arquivo recusado não muda nada. Só no schema descartável `teste`.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const userId = randomUUID();
const other = randomUUID();
const users = [userId, other];
const NOW = new Date("2026-12-21T12:00:00Z");
const as = <T>(id: string, operation: () => Promise<T>) => runAsUser(id, operation);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

type AnyFile = { version: number; groups?: string[]; tables: Record<string, Record<string, unknown>[]> };
type Options = { groups?: unknown };
const AREAS = [
  { key: "investments", exportFile: (groups?: string[]) => exportBackup(NOW, groups), restore: (file: unknown, options?: Options) => restoreBackup(file, options) },
  { key: "income", exportFile: (groups?: string[]) => exportIncomeBackup(NOW, groups), restore: (file: unknown, options?: Options) => restoreIncomeBackup(file, options) },
  { key: "diet", exportFile: (groups?: string[]) => exportDietBackup(NOW, groups), restore: (file: unknown, options?: Options) => restoreDietBackup(file, options) },
] as const;

const read = async (area: (typeof AREAS)[number], groups?: string[], id = userId) => clone(await as(id, () => area.exportFile(groups) as Promise<unknown>)) as AnyFile;
// As cotações são de todos os usuários e não têm dono.
const SHARED = ["marketQuotes", "dailyQuotes"];
// O registro das importações ganha uma linha a cada restauração da Carteira, por conta própria.
const comparable = (file: AnyFile, tables: readonly string[]) => Object.fromEntries(tables.filter((key) => !["dataImports", ...SHARED].includes(key)).map((key) => [key, file.tables[key]]));

/** Uma linha a mais, ou mais de uma, em cada grupo de cada área. */
async function addData(round: number) {
  const day = (value: number) => new Date(Date.UTC(2026, round, value));
  const month = day(1);
  const institution = await prisma.institution.create({ data: { userId, name: `Banco ${round}`, normalizedName: `banco ${round}` } });
  const account = await prisma.account.create({ data: { userId, institutionId: institution.id, name: "Conta" } });
  const asset = await prisma.asset.create({ data: { userId, normalizedKey: `caixa-${round}`, name: `Caixa ${round}`, baseCurrency: "BRL" } });
  const portfolio = await prisma.portfolioMonth.create({ data: { userId, referenceDate: month, status: "REVIEWED", closedAt: month } });
  const position = await prisma.position.create({ data: { userId, portfolioMonthId: portfolio.id, accountId: account.id, assetId: asset.id, quantity: 1000, openingQuantity: 1000, totalBrl: 1000 } });
  await prisma.positionAllocation.create({ data: { userId, positionId: position.id, assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weight: 1 } });
  await prisma.targetPlan.deleteMany({ where: { userId } });
  const plan = await prisma.targetPlan.create({ data: { userId, name: `Metas ${round}` } });
  await prisma.allocationTarget.create({ data: { userId, planId: plan.id, key: "caixa", scope: "ASSET_CLASS", primaryLabel: "Caixa", percentage: 1 } });

  const income = await prisma.incomeMonth.create({ data: { userId, month } });
  await prisma.incomePayslip.create({ data: { userId, incomeMonthId: income.id, employer: "Empresa Exemplo", startsOn: month, endsOn: day(28), grossSalary: 5000, netSalary: 4000 } });
  await prisma.overtimeRule.create({ data: { userId, effectiveFrom: month, dailyHours: 8, weekdayPercent: 50, weekdayBeyondPercent: 75, saturdayPercent: 75, sundayPercent: 100, holidayPercent: 100 } });
  const overtime = await prisma.overtimeMonth.create({ data: { userId, month, startsOn: month, endsOn: day(28), source: "MANUAL", weekdayHours: 2 } });
  await prisma.overtimePayment.create({ data: { userId, overtimeMonthId: overtime.id, paymentMonth: new Date(Date.UTC(2026, round + 1, 1)), hours50: 2 } });

  const diet = await prisma.dietPlan.create({ data: { id: randomUUID(), userId, label: `D${round}`, normalizedLabel: `d${round}`, startDate: month } });
  await prisma.dietMeal.create({ data: { id: randomUUID(), userId, planId: diet.id, position: 0, name: "Refeição 1" } });
  await prisma.dietCheckIn.create({ data: { id: randomUUID(), userId, date: month, weightKg: 72.4 } });
  await prisma.dietPhase.create({ data: { id: randomUUID(), userId, name: `Fase ${round}`, kind: "CUTTING", startDate: month, endDate: day(20) } });
  await prisma.dietEvent.create({ data: { id: randomUUID(), userId, date: month, category: "TRAVEL", description: "Viagem" } });
}

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({ data: users.map((id) => ({ id, name: "teste", email: `${id}@example.test` })) });
  await prisma.moduleGrant.createMany({ data: users.flatMap((id) => (["INVESTMENTS", "INCOME", "DIET"] as const).map((module) => ({ userId: id, module }))) });
  await addData(1);
});

after(async () => {
  if (!isolated) return;
  // Contas e instituições não caem em cascata com o usuário: saem antes.
  const where = { userId: { in: users } };
  await prisma.position.deleteMany({ where });
  await prisma.account.deleteMany({ where });
  await prisma.institution.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.userChangeMark.deleteMany({ where });
  await prisma.$disconnect();
});

test("trocar um grupo, do arquivo completo ou do parcial, deixa os outros idênticos em cada área", { skip: !isolated }, async () => {
  const old = new Map(await Promise.all(AREAS.map(async (area) => [area.key, await read(area)] as const)));
  await addData(2);

  for (const area of AREAS) {
    const { groups } = backupAreaOf(area.key);
    const complete = old.get(area.key)!;
    const now = await read(area);

    for (const group of groups) {
      assert.notDeepEqual(comparable(now, group.tables), comparable(complete, group.tables), `${group.label} mudou desde o backup`);
      const partial = await read(area, [group.key]);
      assert.deepEqual([partial.groups, Object.keys(partial.tables).sort()], [[group.key], [...group.tables].sort()]);
      const imports = (await read(area)).tables.dataImports?.length;
      const rest = groups.filter((candidate) => candidate !== group).flatMap(({ tables }) => tables);

      await as(userId, () => area.restore(complete, { groups: [group.key] }) as Promise<unknown>);
      const restored = await read(area);
      assert.deepEqual(comparable(restored, group.tables), comparable(complete, group.tables), `${group.label} voltou ao arquivo`);
      assert.deepEqual(comparable(restored, rest), comparable(now, rest), `só ${group.label} mudou`);
      if (group.key === "targets") assert.equal(restored.tables.dataImports.length, imports, "trocar só as metas não registra uma importação da carteira");

      // O parcial de antes devolve o grupo ao estado de agora, e a área inteira fica como estava.
      await as(userId, () => area.restore(partial) as Promise<unknown>);
      assert.deepEqual(comparable(await read(area), [...group.tables, ...rest]), comparable(now, [...group.tables, ...rest]));
    }
  }
});

test("o histórico diz as partes restauradas, e a área inteira não diz nenhuma", { skip: !isolated }, async () => {
  const income = AREAS[1];
  const file = await read(income);
  await as(userId, () => income.restore(file, { groups: ["overtime"] }) as Promise<unknown>);
  assert.deepEqual((await as(userId, () => listBackupImports()))[0].areas.map(({ area, groups }) => [area, groups]), [["income", ["overtime"]]]);
  await as(userId, () => income.restore(file) as Promise<unknown>);
  assert.deepEqual((await as(userId, () => listBackupImports()))[0].areas[0].groups, []);
});

test("um grupo que o arquivo não traz, ou desconhecido, é recusado sem mudar nada", { skip: !isolated }, async () => {
  for (const area of AREAS) {
    const [first, second] = backupAreaOf(area.key).groups;
    const before = await read(area);
    const partial = await read(area, [first.key]);
    await assert.rejects(as(userId, () => area.restore(partial, { groups: [second.key] }) as Promise<unknown>), new RegExp(`não traz ${second.label}`));
    await assert.rejects(as(userId, () => area.restore(before, { groups: ["x"] }) as Promise<unknown>), /Escolha pelo menos uma parte/);
    assert.deepEqual(await read(area), before);
  }
});

test("um grupo restaurado noutra conta ganha ids próprios e não toca no dono", { skip: !isolated }, async () => {
  for (const area of AREAS) {
    const group = backupAreaOf(area.key).groups[1];
    const mine = await read(area);
    await as(other, () => area.restore(mine, { groups: [group.key] }) as Promise<unknown>);
    const theirs = await read(area, undefined, other);
    for (const [key, rows] of Object.entries(theirs.tables).filter(([name]) => !SHARED.includes(name))) {
      const inGroup = group.tables.includes(key);
      assert.equal(rows.length, inGroup ? mine.tables[key].length : 0, key);
    }
    assert.deepEqual(await read(area), mine);
  }
});
