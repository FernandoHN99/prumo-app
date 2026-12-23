import type { UnitOfWork } from "@/core/unit-of-work";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import type { SourceActivity, SourceDay, TrainingRepository } from "@/modules/training/application/ports/training";
import type { DateOnly, DateRange, PerZone } from "@/modules/training/domain/training";

// Adaptador do Prisma (spec 144). O cliente recebido já vem preso ao usuário (`scopedPrisma`).

const dateValue = (date: DateOnly) => new Date(`${date}T00:00:00Z`);

/** As cinco zonas nas colunas do banco. */
const zoneColumns = (zones: PerZone | null) => ({
  zone1Seconds: zones?.[0] ?? null,
  zone2Seconds: zones?.[1] ?? null,
  zone3Seconds: zones?.[2] ?? null,
  zone4Seconds: zones?.[3] ?? null,
  zone5Seconds: zones?.[4] ?? null,
});

export class PrismaTrainingRepository implements TrainingRepository {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async lastSyncedAt() {
    const [days, activities] = await Promise.all([
      this.db.trainingDay.aggregate({ _max: { syncedAt: true } }),
      this.db.trainingActivity.aggregate({ _max: { syncedAt: true } }),
    ]);
    return [days._max.syncedAt, activities._max.syncedAt].reduce<Date | null>((latest, date) => (date && (!latest || date > latest) ? date : latest), null);
  }

  async saveDays(days: readonly SourceDay[], syncedAt: Date) {
    // O dia é substituído inteiro; nada aponta para o id dele.
    await this.db.trainingDay.deleteMany({ where: { date: { in: days.map((day) => dateValue(day.date)) } } });
    await this.db.trainingDay.createMany({ data: days.map((day) => ({ ...day, date: dateValue(day.date), syncedAt, userId: SCOPED_USER })) });
  }

  async saveActivities(activities: readonly SourceActivity[], syncedAt: Date) {
    const stored = await this.db.trainingActivity.findMany({
      where: { externalId: { in: activities.map((activity) => activity.externalId) } },
      select: { id: true, externalId: true },
    });
    const ids = new Map(stored.map((row) => [row.externalId, row.id]));
    const rows = activities.map(({ zoneSeconds, ...activity }) => ({ ...activity, ...zoneColumns(zoneSeconds), date: dateValue(activity.date), syncedAt }));

    // Atividade já conhecida mantém o id, para o que vier a apontar para ela.
    for (const row of rows) {
      const id = ids.get(row.externalId);
      if (id) await this.db.trainingActivity.update({ where: { id }, data: row });
    }

    await this.db.trainingActivity.createMany({ data: rows.filter((row) => !ids.has(row.externalId)).map((row) => ({ ...row, userId: SCOPED_USER })) });
  }

  async saveHeartZones([zone1Floor, zone2Floor, zone3Floor, zone4Floor, zone5Floor]: PerZone, syncedAt: Date) {
    await this.db.trainingHeartZones.deleteMany();
    await this.db.trainingHeartZones.create({ data: { zone1Floor, zone2Floor, zone3Floor, zone4Floor, zone5Floor, syncedAt, userId: SCOPED_USER } });
  }

  async removeMissing({ from, to }: DateRange, keptExternalIds: readonly string[]) {
    const { count } = await this.db.trainingActivity.deleteMany({
      where: { date: { gte: dateValue(from), lte: dateValue(to) }, externalId: { notIn: [...keptExternalIds] } },
    });
    return count;
  }
}

export class PrismaTrainingUnitOfWork implements UnitOfWork<TrainingRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (repository: TrainingRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaTrainingRepository(transaction)), { maxWait: 10_000, timeout: 120_000 });
  }
}
