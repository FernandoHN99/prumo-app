import "../support/env";

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import { runAsUser } from "@/lib/user-db";
import { exportBackup, restoreBackup } from "@/modules/backup/application/backup";
import { cloneLatestMonth } from "@/modules/portfolio/application/month-editing";
import { lockMonths } from "@/modules/portfolio/application/month-lock";
import { ensureMonthsUpToDate } from "@/modules/portfolio/application/month-rollover";

// Spec 117, ordem das travas: a virada, a restauração de backup e a clonagem seguram as competências na
// mesma ordem do job de CDI e das edições, sem esperar em círculo. Cada teste põe uma transação segurando um
// mês (o que o job de CDI faz) e, no meio dela, roda a operação; com a ordem errada o Postgres aborta uma das
// duas por impasse. Só roda no schema descartável `teste`; em public é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;

type Seed = { userId: string; septemberId: string; octoberId: string; positionId: string };
const owners: string[] = [];

async function seed(label: string): Promise<Seed> {
  const userId = randomUUID();
  owners.push(userId);
  await prisma.user.create({ data: { id: userId, name: label, email: `${userId}@example.test` } });
  await prisma.moduleGrant.create({ data: { userId, module: "INVESTMENTS" } });
  const institution = await prisma.institution.create({ data: { userId, name: `Banco ${label}`, normalizedName: `banco ${label}` } });
  const account = await prisma.account.create({ data: { userId, institutionId: institution.id, name: "Conta" } });
  const asset = await prisma.asset.create({ data: { userId, normalizedKey: `caixa-${userId}`, name: `Caixa ${label}`, baseCurrency: "BRL" } });
  const september = await prisma.portfolioMonth.create({ data: { userId, referenceDate: new Date("2026-09-01"), status: "DRAFT" } });
  const october = await prisma.portfolioMonth.create({ data: { userId, referenceDate: new Date("2026-10-01"), status: "DRAFT" } });
  const position = await prisma.position.create({
    data: { userId, portfolioMonthId: october.id, accountId: account.id, assetId: asset.id, quantity: 1000, openingQuantity: 1000, totalBrl: 1000 },
  });
  await prisma.positionAllocation.create({ data: { userId, positionId: position.id, assetClass: "Caixa", subclass: "Pós-fixado", duration: "Curto", weight: 1 } });
  return { userId, septemberId: september.id, octoberId: october.id, positionId: position.id };
}

/**
 * Uma transação que trava `first`, avisa que travou, espera um pouco e então faz `then`: o que o job de CDI
 * faz (trava um mês e depois quer outro ou a posição). Devolve quando travou e quando terminou.
 */
function holder(first: string, then: (transaction: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<void>) {
  let ready!: () => void;
  const locked = new Promise<void>((resolve) => (ready = resolve));
  const done = prisma.$transaction(
    async (transaction) => {
      await lockMonths(transaction, [first]);
      ready();
      await new Promise((resolve) => setTimeout(resolve, 400));
      await then(transaction);
    },
    { maxWait: 5_000, timeout: 20_000 },
  );
  return { locked, done };
}

after(async () => {
  if (!isolated) return;
  // Contas e instituições não caem em cascata com o usuário (chave estrangeira sem ação): saem antes.
  const where = { userId: { in: owners } };
  await prisma.position.deleteMany({ where });
  await prisma.account.deleteMany({ where });
  await prisma.institution.deleteMany({ where });
  await prisma.user.deleteMany({ where: { id: { in: owners } } });
  await prisma.$disconnect();
});

test("virada × job de CDI: a virada não segura outubro esperando setembro", { skip: !isolated }, async () => {
  const user = await seed("virada");
  // O job trava setembro e, depois, outubro. A virada (que fecha os rascunhos antigos) precisa de ambos.
  const job = holder(user.septemberId, async (transaction) => {
    await lockMonths(transaction, [user.octoberId]);
  });
  await job.locked;

  const [, outcome] = await Promise.all([
    job.done,
    runAsUser(user.userId, () => ensureMonthsUpToDate(new Date("2026-11-15T15:00:00Z"))),
  ]);

  assert.equal(outcome.state, "created");
  const months = await prisma.portfolioMonth.findMany({ where: { userId: user.userId }, orderBy: { referenceDate: "asc" } });
  assert.deepEqual(
    months.map((month) => [month.referenceDate.toISOString().slice(0, 7), month.status]),
    [["2026-09", "REVIEWED"], ["2026-10", "REVIEWED"], ["2026-11", "DRAFT"]],
  );
});

test("restauração × job de CDI: a restauração trava os meses antes de apagar posições", { skip: !isolated }, async () => {
  const user = await seed("restauracao");
  const file = JSON.parse(JSON.stringify(await runAsUser(user.userId, () => exportBackup())));
  // O job trava outubro e, depois, quer atualizar a posição; a restauração apaga posições antes de meses.
  const job = holder(user.octoberId, async (transaction) => {
    await transaction.position.update({ where: { id: user.positionId }, data: { strategy: "job de CDI" } });
  });
  await job.locked;

  const [, restored] = await Promise.all([job.done, runAsUser(user.userId, () => restoreBackup(file))]);

  assert.ok(restored, "a restauração terminou");
  const position = await prisma.position.findUniqueOrThrow({ where: { id: user.positionId } });
  assert.equal(position.strategy, null, "a restauração vale: devolve o estado do arquivo");
  assert.equal(await prisma.portfolioMonth.count({ where: { userId: user.userId } }), 2);
});

test("clonagens simultâneas: uma de cada vez, cada uma cria um mês diferente e contíguo", { skip: !isolated }, async () => {
  const user = await seed("clonagem");
  await prisma.portfolioMonth.update({ where: { id: user.septemberId }, data: { status: "REVIEWED" } });

  const attempts = await Promise.allSettled([
    runAsUser(user.userId, () => cloneLatestMonth()),
    runAsUser(user.userId, () => cloneLatestMonth()),
  ]);

  const failures = attempts.flatMap((attempt) => (attempt.status === "rejected" ? [String(attempt.reason?.message ?? attempt.reason)] : []));
  assert.ok(attempts.some((attempt) => attempt.status === "fulfilled"), "ao menos uma clonagem funcionou");
  assert.ok(failures.every((message) => /já é a do mês corrente|mudou/.test(message)), failures.join(" | "));

  const months = (await prisma.portfolioMonth.findMany({ where: { userId: user.userId }, orderBy: { referenceDate: "asc" } })).map((month) =>
    month.referenceDate.toISOString().slice(0, 7),
  );
  assert.equal(new Set(months).size, months.length, "nenhum mês duplicado");
  assert.equal(months.length, 2 + attempts.filter((attempt) => attempt.status === "fulfilled").length);
  // Cada mês novo traz a posição do anterior: nenhuma clonagem copiou um mês pela metade.
  const created = months.slice(2);
  for (const month of created) {
    const positions = await prisma.position.count({ where: { userId: user.userId, portfolioMonth: { referenceDate: new Date(`${month}-01`) } } });
    assert.equal(positions, 1, `${month} tem a posição copiada`);
  }
});
