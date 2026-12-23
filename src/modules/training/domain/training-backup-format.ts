// Backup de Treinos (spec 144): arquivo próprio, só com os dados do usuário. Formato: docs/backup-format.md.

export const TRAINING_BACKUP_FORMAT = "prumo-treinos";
export const TRAINING_BACKUP_VERSION = 2;

export const TRAINING_BACKUP_TABLES = [
  { key: "trainingDays", label: "Dias com gasto" },
  { key: "trainingActivities", label: "Treinos" },
  { key: "trainingHeartZones", label: "Zonas cardíacas" },
] as const;

export type TrainingBackupTableKey = (typeof TRAINING_BACKUP_TABLES)[number]["key"];
export type TrainingBackupRow = Record<string, unknown>;
export type TrainingBackupCounts = Record<TrainingBackupTableKey, number>;

export type TrainingBackupFile = {
  format: typeof TRAINING_BACKUP_FORMAT;
  version: typeof TRAINING_BACKUP_VERSION;
  exportedAt: string;
  tables: Record<TrainingBackupTableKey, TrainingBackupRow[]>;
};

export type TrainingBackupPreview = {
  exportedAt: string;
  version: number;
  firstDay: string | null;
  lastDay: string | null;
  file: TrainingBackupCounts;
  current: TrainingBackupCounts;
};

export type TrainingRestoreResponse =
  | { state: "checked"; preview: TrainingBackupPreview }
  | { state: "restored"; counts: TrainingBackupCounts }
  | { state: "invalid"; message: string };

/** prumo-treinos-AAAA-MM-DD-HHMM.json, em UTC. */
export function trainingBackupFileName(date: Date) {
  const stamp = date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${TRAINING_BACKUP_FORMAT}-${stamp}.json`;
}
