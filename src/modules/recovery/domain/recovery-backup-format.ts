// Backup de Recuperação (spec 147): arquivo próprio, só com os dados do usuário. Formato: docs/backup-format.md.

export const RECOVERY_BACKUP_FORMAT = "prumo-recuperacao";
export const RECOVERY_BACKUP_VERSION = 1;

export const RECOVERY_BACKUP_TABLES = [{ key: "recoveryDays", label: "Dias de sono e recuperação" }] as const;

export type RecoveryBackupTableKey = (typeof RECOVERY_BACKUP_TABLES)[number]["key"];
export type RecoveryBackupCounts = Record<RecoveryBackupTableKey, number>;

export type RecoveryBackupFile = {
  format: typeof RECOVERY_BACKUP_FORMAT;
  version: typeof RECOVERY_BACKUP_VERSION;
  exportedAt: string;
  tables: Record<RecoveryBackupTableKey, Record<string, unknown>[]>;
};

export type RecoveryBackupPreview = {
  exportedAt: string;
  version: number;
  firstDay: string | null;
  lastDay: string | null;
  file: RecoveryBackupCounts;
  current: RecoveryBackupCounts;
};

export type RecoveryRestoreResponse =
  | { state: "checked"; preview: RecoveryBackupPreview }
  | { state: "restored"; counts: RecoveryBackupCounts }
  | { state: "invalid"; message: string };

/** prumo-recuperacao-AAAA-MM-DD-HHMM.json, em UTC. */
export function recoveryBackupFileName(date: Date) {
  const stamp = date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${RECOVERY_BACKUP_FORMAT}-${stamp}.json`;
}
