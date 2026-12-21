// Backup de Saúde (spec 120): um arquivo próprio, separado dos das outras áreas. Restaurar a Saúde nunca toca na
// carteira, em Gastos familiares ou em Recebimentos, e o contrário também vale. O arquivo leva só os dados do usuário,
// sem o usuário, e nunca concessões, papéis ou dados de outra área. Formato: docs/backup-format.md.

export const HEALTH_BACKUP_FORMAT = "prumo-saude";
export const HEALTH_BACKUP_VERSION = 1;

/** Tabelas na ordem de gravação: cada uma depois das que ela referencia. */
export const HEALTH_BACKUP_TABLES = [
  { key: "medications", label: "Remédios" },
  { key: "medicationDoses", label: "Doses" },
] as const;

export type HealthBackupTableKey = (typeof HEALTH_BACKUP_TABLES)[number]["key"];

export type HealthBackupRow = Record<string, unknown>;

export type HealthBackupFile = {
  format: typeof HEALTH_BACKUP_FORMAT;
  version: typeof HEALTH_BACKUP_VERSION;
  exportedAt: string;
  tables: Record<HealthBackupTableKey, HealthBackupRow[]>;
};

export type HealthBackupCounts = Record<HealthBackupTableKey, number>;

export type HealthBackupPreview = {
  exportedAt: string;
  version: number;
  /** O dia da primeira e da última dose do arquivo, "AAAA-MM-DD", no relógio de São Paulo. */
  firstDay: string | null;
  lastDay: string | null;
  file: HealthBackupCounts;
  current: HealthBackupCounts;
};

export type HealthRestoreResponse =
  | { state: "checked"; preview: HealthBackupPreview }
  | { state: "restored"; counts: HealthBackupCounts }
  | { state: "invalid"; message: string };

/** prumo-saude-AAAA-MM-DD-HHMM.json, em UTC. */
export function healthBackupFileName(date: Date) {
  const stamp = date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${HEALTH_BACKUP_FORMAT}-${stamp}.json`;
}
