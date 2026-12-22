import type { BackupGroup } from "@/modules/backup/domain/backup-groups";

// Backup da Dieta (spec 137): um arquivo próprio, separado dos das outras áreas, no padrão da Saúde (spec 120). Leva só
// os dados do usuário, sem o usuário, e os dados das fotos e dos PDFs, mas não os arquivos: eles continuam no
// armazenamento da conta. Formato: docs/backup-format.md.

export const DIET_BACKUP_FORMAT = "prumo-dieta";
/** 2: o cadastro de alimentos e do que cada item é feito (spec 139). A 1 ainda restaura, sem eles. */
export const DIET_BACKUP_VERSION = 2;
/** O arquivo com só alguns grupos da área (spec 145): as tabelas da versão 2, mais `groups`. A próxima mudança de formato pula este número. */
export const DIET_BACKUP_PARTIAL_VERSION = 3;

/** Tabelas na ordem de gravação: cada uma depois das que ela referencia. */
export const DIET_BACKUP_TABLES = [
  { key: "dietPhases", label: "Fases" },
  { key: "dietPlans", label: "Dietas" },
  { key: "dietDayTypes", label: "Tipos de dia" },
  { key: "dietMeals", label: "Refeições" },
  { key: "dietMealItems", label: "Alimentos" },
  { key: "dietFoods", label: "Cadastro de alimentos" },
  { key: "dietItemFoods", label: "Composição dos alimentos" },
  { key: "dietAdjustments", label: "Ajustes" },
  { key: "dietCheckIns", label: "Check-ins" },
  { key: "dietPhotos", label: "Fotos" },
  { key: "dietEvents", label: "Eventos" },
] as const;

/** Tabelas que a versão 1 não tinha. */
export const DIET_BACKUP_SINCE_V2: readonly string[] = ["dietFoods", "dietItemFoods"];

export type DietBackupTableKey = (typeof DIET_BACKUP_TABLES)[number]["key"];

/** As partes que se exportam e se restauram sozinhas (spec 145). */
export const DIET_BACKUP_GROUPS = [
  { key: "plans", label: "Dietas e alimentos", tables: ["dietPlans", "dietDayTypes", "dietMeals", "dietMealItems", "dietFoods", "dietItemFoods", "dietAdjustments"] },
  { key: "checkIns", label: "Check-ins e fotos", tables: ["dietCheckIns", "dietPhotos"] },
  { key: "phasesAndEvents", label: "Fases e eventos", tables: ["dietPhases", "dietEvents"] },
] as const satisfies readonly BackupGroup<DietBackupTableKey>[];

export type DietBackupRow = Record<string, unknown>;

export type DietBackupFile = {
  format: typeof DIET_BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  /** Só no arquivo parcial (`DIET_BACKUP_PARTIAL_VERSION`), que traz apenas as tabelas destes grupos. */
  groups?: string[];
  tables: Record<DietBackupTableKey, DietBackupRow[]>;
};

export type DietBackupCounts = Record<DietBackupTableKey, number>;

export type DietBackupPreview = {
  exportedAt: string;
  version: number;
  /** O primeiro e o último check-in do arquivo, "AAAA-MM-DD". */
  firstDay: string | null;
  lastDay: string | null;
  file: DietBackupCounts;
  current: DietBackupCounts;
  warnings: string[];
  /** Fotos e PDFs que não estão guardados nesta conta: só voltam se o backup os trouxer (.zip, spec 138). */
  fileWarnings: { group: string; message: string }[];
};

export type DietRestoreResponse =
  | { state: "checked"; preview: DietBackupPreview }
  | { state: "restored"; counts: DietBackupCounts }
  | { state: "invalid"; message: string };

/** prumo-dieta-AAAA-MM-DD-HHMM.json, em UTC. */
export function dietBackupFileName(date: Date) {
  const stamp = date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${DIET_BACKUP_FORMAT}-${stamp}.json`;
}
