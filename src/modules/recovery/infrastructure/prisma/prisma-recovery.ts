import type { UnitOfWork } from "@/core/unit-of-work";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import type { RecoveryRepository } from "@/modules/recovery/application/ports/recovery";
import type { RecoveryDayRecord } from "@/modules/recovery/domain/recovery";

// Adaptador do Prisma (spec 147). O cliente recebido já vem preso ao usuário (`scopedPrisma`).

const dateValue = (date: string) => new Date(`${date}T00:00:00Z`);

export class PrismaRecoveryRepository implements RecoveryRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async lastSyncedAt() {
    return (await this.db.recoveryDay.aggregate({ _max: { syncedAt: true } }))._max.syncedAt;
  }

  async saveDays(days: readonly RecoveryDayRecord[], syncedAt: Date) {
    const stored = await this.db.recoveryDay.findMany({ where: { date: { in: days.map((day) => dateValue(day.date)) } }, select: { id: true, date: true } });
    const ids = new Map(stored.map((row) => [row.date.toISOString().slice(0, 10), row.id]));

    for (const { date, ...values } of days) {
      const id = ids.get(date);
      // A fonte às vezes deixa de mandar um valor: o que já foi lido fica.
      if (id) await this.db.recoveryDay.update({ where: { id }, data: { ...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null)), syncedAt } });
    }

    await this.db.recoveryDay.createMany({
      data: days.filter((day) => !ids.has(day.date)).map((day) => ({ ...day, date: dateValue(day.date), syncedAt, userId: SCOPED_USER })),
    });
  }
}

export class PrismaRecoveryUnitOfWork implements UnitOfWork<RecoveryRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (repository: RecoveryRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaRecoveryRepository(transaction)), { maxWait: 10_000, timeout: 120_000 });
  }
}
