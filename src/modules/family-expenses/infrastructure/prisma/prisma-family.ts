import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import {
  FamilyUniqueConflict,
  type EntryData,
  type EntrySnapshot,
  type FamilyRepository,
  type SeriesSnapshot,
  type SharedSeriesFields,
} from "@/modules/family-expenses/application/ports/family";
import type { EntryStatus, SeriesKind } from "@/modules/family-expenses/domain/ledger";

// Adaptador do Prisma de Gastos familiares (spec 142, F5). O cliente está preso ao usuário; o `userId` só entra na
// trava da série, que é SQL direto.

type Transaction = Prisma.TransactionClient;

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

async function unique<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    throw isUniqueViolation(error) ? new FamilyUniqueConflict() : error;
  }
}

const ENTRY_SNAPSHOT = {
  id: true,
  contactId: true,
  competence: true,
  description: true,
  direction: true,
  amount: true,
  status: true,
  seriesId: true,
  installment: true,
  createdAt: true,
} as const;

export class PrismaFamilyRepository implements FamilyRepository {
  constructor(
    private readonly db: Transaction,
    private readonly userId: string,
  ) {}

  async contactExists(id: string) {
    return (await this.db.familyContact.findFirst({ where: { id }, select: { id: true } })) !== null;
  }

  async contactByKey(normalizedName: string) {
    return (await this.db.familyContact.findFirst({ where: { normalizedName }, select: { id: true } }))?.id ?? null;
  }

  async createContact(name: string, normalizedName: string) {
    return (await unique(() => this.db.familyContact.create({ data: { userId: SCOPED_USER, name, normalizedName }, select: { id: true } }))).id;
  }

  async renameContact(id: string, name: string, normalizedName: string) {
    return (await unique(() => this.db.familyContact.updateMany({ where: { id }, data: { name, normalizedName } }))).count;
  }

  async contactUsage(id: string) {
    return (await this.db.familyEntry.count({ where: { contactId: id } })) + (await this.db.familySeries.count({ where: { contactId: id } }));
  }

  async deleteContact(id: string) {
    return (await this.db.familyContact.deleteMany({ where: { id } })).count;
  }

  async createEntry(id: string, data: EntryData) {
    await unique(() => this.db.familyEntry.create({ data: { id, userId: SCOPED_USER, ...data } }));
  }

  async createSeries(series: Omit<SeriesSnapshot, "createdAt">) {
    await unique(() => this.db.familySeries.create({ data: { ...series, userId: SCOPED_USER } }));
  }

  async createSeriesEntries(seriesId: string, shared: SharedSeriesFields, entries: { competence: Date; installment: number }[]) {
    await this.db.familyEntry.createMany({
      data: entries.map((entry) => ({ ...shared, ...entry, userId: SCOPED_USER, status: "PENDING" as const, seriesId })),
    });
  }

  async requestRecorded(requestId: string) {
    const [entry, series] = await Promise.all([
      this.db.familyEntry.count({ where: { id: requestId } }),
      this.db.familySeries.count({ where: { id: requestId } }),
    ]);
    return entry + series;
  }

  async updateEntry(id: string, data: EntryData) {
    return (await this.db.familyEntry.updateMany({ where: { id }, data })).count;
  }

  async lockSeries(seriesId: string) {
    const locked = await this.db.$queryRaw<{ id: string }[]>`
      SELECT "id"::text AS "id" FROM "family_series"
      WHERE "id" = ${seriesId}::uuid AND "user_id" = ${this.userId}::uuid FOR UPDATE`;
    return locked.length > 0;
  }

  series(seriesId: string) {
    return this.db.familySeries.findFirst({ where: { id: seriesId }, select: { firstCompetence: true, count: true } });
  }

  seriesMembers(seriesId: string) {
    return this.db.familyEntry.findMany({ where: { seriesId }, select: { id: true, installment: true, status: true } });
  }

  async updateSeries(seriesId: string, data: SharedSeriesFields & { kind: SeriesKind; firstCompetence: Date; count: number }) {
    await this.db.familySeries.updateMany({ where: { id: seriesId }, data });
  }

  async deletePendingMembers(seriesId: string, ids: readonly string[]) {
    await this.db.familyEntry.deleteMany({ where: { id: { in: [...ids] }, seriesId, status: "PENDING" } });
  }

  async updatePendingMember(seriesId: string, id: string, data: SharedSeriesFields & { competence: Date }) {
    await this.db.familyEntry.updateMany({ where: { id, seriesId, status: "PENDING" }, data });
  }

  async entriesToDelete(where: { ids: string[] } | { seriesId: string }): Promise<EntrySnapshot[]> {
    const rows = await this.db.familyEntry.findMany({
      where: "ids" in where ? { id: { in: where.ids } } : { seriesId: where.seriesId, status: "PENDING" },
      select: ENTRY_SNAPSHOT,
    });
    return rows.map(({ amount, ...row }) => ({ ...row, amount: amount.toString() }));
  }

  async deleteEntries(ids: readonly string[]) {
    await this.db.familyEntry.deleteMany({ where: { id: { in: [...ids] } } });
  }

  async emptiedSeries(ids: readonly string[]): Promise<SeriesSnapshot[]> {
    const rows = await this.db.familySeries.findMany({ where: { id: { in: [...ids] }, entries: { none: {} } } });
    return rows.map((series) => ({
      id: series.id,
      contactId: series.contactId,
      kind: series.kind,
      description: series.description,
      direction: series.direction,
      amount: series.amount.toString(),
      firstCompetence: series.firstCompetence,
      count: series.count,
      createdAt: series.createdAt,
    }));
  }

  async deleteSeries(ids: readonly string[]) {
    await this.db.familySeries.deleteMany({ where: { id: { in: [...ids] } } });
  }

  async restore(series: SeriesSnapshot[], entries: EntrySnapshot[]) {
    if (series.length > 0) {
      await this.db.familySeries.createMany({ data: series.map((row) => ({ ...row, userId: SCOPED_USER })), skipDuplicates: true });
    }
    await this.db.familyEntry.createMany({ data: entries.map((row) => ({ ...row, userId: SCOPED_USER })), skipDuplicates: true });
  }

  async setStatus(ids: readonly string[], from: EntryStatus, to: EntryStatus) {
    return (await this.db.familyEntry.updateMany({ where: { id: { in: [...ids] }, status: from }, data: { status: to } })).count;
  }
}

export class PrismaFamilyUnitOfWork implements UnitOfWork<FamilyRepository> {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly userId: string,
  ) {}

  run<T>(work: (family: FamilyRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaFamilyRepository(transaction, this.userId)), { maxWait: 10_000, timeout: 30_000 });
  }
}
