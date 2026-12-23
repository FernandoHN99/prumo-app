import { randomUUID } from "node:crypto";

import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { SCOPED_USER } from "@/lib/user-db";
import { currentFormatName } from "@/modules/backup/domain/format-name";
import { getRecoveryContext } from "@/modules/recovery/application/recovery-db";
import {
  RECOVERY_BACKUP_FORMAT,
  RECOVERY_BACKUP_VERSION,
  type RecoveryBackupCounts,
  type RecoveryBackupFile,
  type RecoveryBackupPreview,
} from "@/modules/recovery/domain/recovery-backup-format";

// Backup de Recuperação (spec 147). A restauração substitui só a tabela da área, numa transação, depois de conferir o
// arquivo inteiro. Os ids não vão para o arquivo: nada aponta para eles, e o banco gera novos.

export class RecoveryBackupValidationError extends Error {}

const instant = z.iso.datetime({ offset: true });
const seconds = z.number().int().min(0).max(1_000_000).nullable();
const score = z.number().int().min(0).max(100).nullable();
const rate = z.number().int().min(1).max(1_000).nullable();

const fileSchema = z.strictObject({
  format: z.string(),
  version: z.literal(RECOVERY_BACKUP_VERSION),
  exportedAt: instant,
  tables: z.strictObject({
    recoveryDays: z.array(
      z
        .strictObject({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(value))),
          sleepSeconds: seconds,
          sleepScore: score,
          hrvMs: rate,
          hrvLowMs: rate,
          hrvHighMs: rate,
          restingHeartRate: rate,
          minHeartRate: rate,
          maxHeartRate: rate,
          stress: score,
          wakeBattery: score,
          syncedAt: instant,
        })
        .refine((row) => row.hrvLowMs === null || row.hrvHighMs === null || row.hrvLowMs <= row.hrvHighMs),
    ),
  }),
});

export async function exportRecoveryBackup(now = new Date()): Promise<RecoveryBackupFile> {
  const { prisma } = await getRecoveryContext();
  const rows = await prisma.recoveryDay.findMany({ orderBy: { date: "asc" }, omit: { id: true, userId: true } });

  return {
    format: RECOVERY_BACKUP_FORMAT,
    version: RECOVERY_BACKUP_VERSION,
    exportedAt: now.toISOString(),
    tables: { recoveryDays: rows.map((row) => ({ ...row, date: row.date.toISOString().slice(0, 10), syncedAt: row.syncedAt.toISOString() })) },
  };
}

export function parseRecoveryBackup(input: unknown) {
  const format = input && typeof input === "object" ? currentFormatName((input as { format?: unknown }).format) : null;

  if (format !== RECOVERY_BACKUP_FORMAT) {
    throw new RecoveryBackupValidationError("O arquivo não é um backup de Recuperação.");
  }

  const parsed = fileSchema.safeParse(input);

  if (!parsed.success) {
    throw new RecoveryBackupValidationError(`O backup tem um campo inválido (${parsed.error.issues[0]?.path.join(".") || "arquivo"}).`);
  }

  const { recoveryDays } = parsed.data.tables;

  if (new Set(recoveryDays.map((row) => row.date)).size !== recoveryDays.length) {
    throw new RecoveryBackupValidationError("O backup repete um dia.");
  }

  return parsed.data;
}

const currentCounts = async (client: Prisma.TransactionClient): Promise<RecoveryBackupCounts> => ({ recoveryDays: await client.recoveryDay.count() });

export async function previewRecoveryBackup(input: unknown): Promise<RecoveryBackupPreview> {
  const { prisma } = await getRecoveryContext();
  const file = parseRecoveryBackup(input);
  const days = file.tables.recoveryDays.map((row) => row.date).sort();

  return {
    exportedAt: file.exportedAt,
    version: file.version,
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    file: { recoveryDays: days.length },
    current: await currentCounts(prisma),
  };
}

export async function restoreRecoveryBackup(input: unknown, options: { importId?: string } = {}): Promise<RecoveryBackupCounts> {
  const { prisma } = await getRecoveryContext();
  const file = parseRecoveryBackup(input);

  return (prisma as PrismaClient).$transaction(
    async (transaction) => {
      await transaction.recoveryDay.deleteMany();
      await transaction.recoveryDay.createMany({
        data: file.tables.recoveryDays.map((row) => ({ ...row, date: new Date(`${row.date}T00:00:00Z`), syncedAt: new Date(row.syncedAt), userId: SCOPED_USER })),
      });
      await transaction.backupImportLog.create({
        data: { userId: SCOPED_USER, groupId: options.importId ?? randomUUID(), area: "recovery", exportedAt: new Date(file.exportedAt), formatVersion: file.version },
      });

      return currentCounts(transaction);
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}
