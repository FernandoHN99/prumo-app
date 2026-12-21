import { randomUUID } from "node:crypto";

import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { SCOPED_USER } from "@/lib/user-db";
import { currentFormatName } from "@/modules/backup/domain/format-name";
import { getTrainingContext } from "@/modules/training/application/training-db";
import {
  TRAINING_BACKUP_FORMAT,
  TRAINING_BACKUP_TABLES,
  TRAINING_BACKUP_VERSION,
  type TrainingBackupCounts,
  type TrainingBackupFile,
  type TrainingBackupPreview,
} from "@/modules/training/domain/training-backup-format";

// Backup de Treinos (spec 144). A restauração substitui só as duas tabelas da área, numa transação, depois de conferir
// o arquivo inteiro. Os ids não vão para o arquivo: nada aponta para eles, e o banco gera novos.

export class TrainingBackupValidationError extends Error {}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(value)));
const instant = z.iso.datetime({ offset: true });
const whole = z.number().int().min(0).max(10_000_000);

const fileSchema = z.strictObject({
  format: z.string(),
  version: z.literal(TRAINING_BACKUP_VERSION),
  exportedAt: instant,
  tables: z.strictObject({
    trainingDays: z.array(
      z.strictObject({ date, totalKcal: whole, activeKcal: whole, restingKcal: whole, steps: whole.nullable(), syncedAt: instant }),
    ),
    trainingActivities: z.array(
      z.strictObject({
        externalId: z.string().min(1).max(100),
        typeKey: z.string().min(1).max(100),
        name: z.string().max(500),
        startedAt: instant,
        date,
        durationSeconds: whole,
        distanceMeters: whole.nullable(),
        kcal: whole.nullable(),
        avgHeartRate: whole.nullable(),
        maxHeartRate: whole.nullable(),
        syncedAt: instant,
      }),
    ),
  }),
});

const dateValue = (value: string) => new Date(`${value}T00:00:00Z`);
const day = (value: Date) => value.toISOString().slice(0, 10);

export async function exportTrainingBackup(now = new Date()): Promise<TrainingBackupFile> {
  const { prisma } = await getTrainingContext();
  const [days, activities] = await (prisma as PrismaClient).$transaction(
    (transaction) =>
      Promise.all([transaction.trainingDay.findMany({ orderBy: { date: "asc" } }), transaction.trainingActivity.findMany({ orderBy: { startedAt: "asc" } })]),
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 },
  );

  return {
    format: TRAINING_BACKUP_FORMAT,
    version: TRAINING_BACKUP_VERSION,
    exportedAt: now.toISOString(),
    tables: {
      trainingDays: days.map((row) => ({
        date: day(row.date),
        totalKcal: row.totalKcal,
        activeKcal: row.activeKcal,
        restingKcal: row.restingKcal,
        steps: row.steps,
        syncedAt: row.syncedAt.toISOString(),
      })),
      trainingActivities: activities.map((row) => ({
        externalId: row.externalId,
        typeKey: row.typeKey,
        name: row.name,
        startedAt: row.startedAt.toISOString(),
        date: day(row.date),
        durationSeconds: row.durationSeconds,
        distanceMeters: row.distanceMeters,
        kcal: row.kcal,
        avgHeartRate: row.avgHeartRate,
        maxHeartRate: row.maxHeartRate,
        syncedAt: row.syncedAt.toISOString(),
      })),
    },
  };
}

export function parseTrainingBackup(input: unknown) {
  const format = input && typeof input === "object" ? currentFormatName((input as { format?: unknown }).format) : null;

  if (format !== TRAINING_BACKUP_FORMAT) {
    throw new TrainingBackupValidationError("O arquivo não é um backup de Treinos.");
  }

  const parsed = fileSchema.safeParse(input);

  if (!parsed.success) {
    throw new TrainingBackupValidationError(`O backup tem um campo inválido (${parsed.error.issues[0]?.path.join(".") || "arquivo"}).`);
  }

  const { trainingDays, trainingActivities } = parsed.data.tables;

  if (new Set(trainingDays.map((row) => row.date)).size !== trainingDays.length) {
    throw new TrainingBackupValidationError("O backup repete um dia.");
  }

  if (new Set(trainingActivities.map((row) => row.externalId)).size !== trainingActivities.length) {
    throw new TrainingBackupValidationError("O backup repete um treino.");
  }

  return parsed.data;
}

const countsOf = (tables: ReturnType<typeof parseTrainingBackup>["tables"]): TrainingBackupCounts =>
  Object.fromEntries(TRAINING_BACKUP_TABLES.map(({ key }) => [key, tables[key].length])) as TrainingBackupCounts;

async function currentCounts(client: Prisma.TransactionClient): Promise<TrainingBackupCounts> {
  return { trainingDays: await client.trainingDay.count(), trainingActivities: await client.trainingActivity.count() };
}

export async function previewTrainingBackup(input: unknown): Promise<TrainingBackupPreview> {
  const { prisma } = await getTrainingContext();
  const file = parseTrainingBackup(input);
  const days = [...file.tables.trainingDays, ...file.tables.trainingActivities].map((row) => row.date).sort();

  return {
    exportedAt: file.exportedAt,
    version: file.version,
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    file: countsOf(file.tables),
    current: await currentCounts(prisma),
  };
}

export async function restoreTrainingBackup(input: unknown, options: { importId?: string } = {}): Promise<TrainingBackupCounts> {
  const { prisma } = await getTrainingContext();
  const file = parseTrainingBackup(input);
  const { trainingDays, trainingActivities } = file.tables;

  return (prisma as PrismaClient).$transaction(
    async (transaction) => {
      await transaction.trainingDay.deleteMany();
      await transaction.trainingActivity.deleteMany();
      await transaction.trainingDay.createMany({
        data: trainingDays.map((row) => ({ ...row, date: dateValue(row.date), syncedAt: new Date(row.syncedAt), userId: SCOPED_USER })),
      });
      await transaction.trainingActivity.createMany({
        data: trainingActivities.map((row) => ({
          ...row,
          date: dateValue(row.date),
          startedAt: new Date(row.startedAt),
          syncedAt: new Date(row.syncedAt),
          userId: SCOPED_USER,
        })),
      });
      await transaction.backupImportLog.create({
        data: { userId: SCOPED_USER, groupId: options.importId ?? randomUUID(), area: "training", exportedAt: new Date(file.exportedAt), formatVersion: file.version },
      });

      return currentCounts(transaction);
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}
