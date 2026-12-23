import type { AppModule } from "@/generated/prisma/enums";
import { BACKUP_FORMAT, BACKUP_GROUPS, BACKUP_TABLES } from "@/modules/backup/domain/backup-format";
import type { BackupGroup } from "@/modules/backup/domain/backup-groups";
import { currentFormatName } from "@/modules/backup/domain/format-name";
import { DIET_BACKUP_FORMAT, DIET_BACKUP_GROUPS, DIET_BACKUP_TABLES } from "@/modules/diet/domain/diet-backup-format";
import { FAMILY_BACKUP_FORMAT, FAMILY_BACKUP_TABLES } from "@/modules/family-expenses/domain/family-backup-format";
import { HEALTH_BACKUP_FORMAT, HEALTH_BACKUP_TABLES } from "@/modules/health/domain/health-backup-format";
import { INCOME_BACKUP_FORMAT, INCOME_BACKUP_GROUPS, INCOME_BACKUP_TABLES } from "@/modules/income/domain/income-backup-format";
import { RECOVERY_BACKUP_FORMAT, RECOVERY_BACKUP_TABLES } from "@/modules/recovery/domain/recovery-backup-format";
import { TRAINING_BACKUP_FORMAT, TRAINING_BACKUP_TABLES } from "@/modules/training/domain/training-backup-format";

// Backup único (spec 112): um envelope sobre os arquivos próprios das áreas, que
// continuam como eram (formato, versão e conversões de cada uma, em
// docs/backup-format.md). O envelope é montado e dividido no navegador; cada área
// segue sendo conferida e restaurada pela rota dela. Sem dependências de banco.

export const FULL_BACKUP_FORMAT = "prumo-backup-completo";
export const FULL_BACKUP_VERSION = 1;

export type BackupAreaKey = "investments" | "familyExpenses" | "income" | "health" | "diet" | "training" | "recovery";

export type BackupAreaTable = { key: string; label: string };

export type BackupArea = {
  key: BackupAreaKey;
  label: string;
  /** O `format` do arquivo próprio da área. */
  format: string;
  /** A área que o usuário liga na Configuração (spec 121): sem ela, a área não entra no backup. */
  module: AppModule;
  exportUrl: string;
  restoreUrl: string;
  /** As tabelas que o resumo da conferência mostra, na ordem do arquivo. */
  tables: readonly BackupAreaTable[];
  /** As partes que se exportam e se restauram sozinhas (spec 145); vazio: a área vai inteira. */
  groups: readonly BackupGroup[];
  /** O que avisar ao trocar só uma parte, quando os números de uma dependem da outra. */
  partialNote?: string;
};

/** As áreas com backup, na ordem em que o arquivo as grava e a restauração as aplica. */
export const BACKUP_AREAS: readonly BackupArea[] = [
  {
    key: "investments",
    label: "Investimentos",
    format: BACKUP_FORMAT,
    module: "INVESTMENTS",
    exportUrl: "/api/backup",
    restoreUrl: "/api/backup/restore",
    // As tabelas auxiliares da carteira não têm rótulo e ficam fora do resumo.
    tables: BACKUP_TABLES.flatMap((table) => (table.label ? [{ key: table.key, label: table.label }] : [])),
    groups: BACKUP_GROUPS,
    partialNote: "As metas usam os nomes das categorias da carteira: confira-as depois de trocar só uma parte.",
  },
  {
    key: "familyExpenses",
    label: "Gastos familiares",
    format: FAMILY_BACKUP_FORMAT,
    module: "FAMILY_EXPENSES",
    exportUrl: "/api/gastos-familiares/backup",
    restoreUrl: "/api/gastos-familiares/backup/restore",
    tables: FAMILY_BACKUP_TABLES,
    groups: [],
  },
  {
    key: "income",
    label: "Renda",
    format: INCOME_BACKUP_FORMAT,
    module: "INCOME",
    exportUrl: "/api/recebimentos/backup",
    restoreUrl: "/api/recebimentos/backup/restore",
    tables: INCOME_BACKUP_TABLES,
    groups: INCOME_BACKUP_GROUPS,
    partialNote: "O valor das horas extras sai dos holerites: trocar só uma parte pode mudá-lo.",
  },
  {
    key: "health",
    label: "Saúde",
    format: HEALTH_BACKUP_FORMAT,
    module: "HEALTH",
    exportUrl: "/api/saude/backup",
    restoreUrl: "/api/saude/backup/restore",
    tables: HEALTH_BACKUP_TABLES,
    groups: [],
  },
  {
    key: "diet",
    label: "Dieta",
    format: DIET_BACKUP_FORMAT,
    module: "DIET",
    exportUrl: "/api/dieta/backup",
    restoreUrl: "/api/dieta/backup/restore",
    tables: DIET_BACKUP_TABLES,
    groups: DIET_BACKUP_GROUPS,
  },
  {
    key: "training",
    label: "Treinos",
    format: TRAINING_BACKUP_FORMAT,
    module: "TRAINING",
    exportUrl: "/api/treinos/backup",
    restoreUrl: "/api/treinos/backup/restore",
    tables: TRAINING_BACKUP_TABLES,
    groups: [],
  },
  {
    key: "recovery",
    label: "Recuperação",
    format: RECOVERY_BACKUP_FORMAT,
    module: "RECOVERY",
    exportUrl: "/api/recuperacao/backup",
    restoreUrl: "/api/recuperacao/backup/restore",
    tables: RECOVERY_BACKUP_TABLES,
    groups: [],
  },
];

export function backupAreaOf(key: BackupAreaKey): BackupArea {
  return BACKUP_AREAS.find((area) => area.key === key)!;
}

/** As áreas que o usuário pode exportar e restaurar, pelas concessões dele. */
export function selectableAreas(modules: readonly AppModule[]): BackupAreaKey[] {
  return BACKUP_AREAS.filter((area) => modules.includes(area.module)).map((area) => area.key);
}

export type BackupAreas = Partial<Record<BackupAreaKey, unknown>>;

export type FullBackupFile = {
  format: typeof FULL_BACKUP_FORMAT;
  version: typeof FULL_BACKUP_VERSION;
  exportedAt: string;
  areas: BackupAreas;
};

/** Junta os arquivos próprios das áreas no arquivo completo, na ordem de `BACKUP_AREAS`. */
export function buildFullBackup(areas: BackupAreas, now = new Date()): FullBackupFile {
  const ordered: BackupAreas = {};

  for (const area of BACKUP_AREAS) {
    if (area.key in areas) {
      ordered[area.key] = areas[area.key];
    }
  }

  return { format: FULL_BACKUP_FORMAT, version: FULL_BACKUP_VERSION, exportedAt: now.toISOString(), areas: ordered };
}

/** prumo-backup-completo-AAAA-MM-DD-HHMM.json, em UTC; `.zip` quando leva fotos e PDFs (spec 138). */
export function fullBackupFileName(date: Date, extension: "json" | "zip" = "json") {
  const stamp = date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${FULL_BACKUP_FORMAT}-${stamp}.${extension}`;
}

export type BackupSource =
  | {
      ok: true;
      /** `completo`, ou a área de um arquivo antigo de uma área só. */
      kind: "completo" | BackupAreaKey;
      exportedAt: string | null;
      areas: BackupAreas;
    }
  | { ok: false; message: string };

const NOT_A_BACKUP = "O arquivo não é um backup deste aplicativo.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Uma data ilegível vale como ausente: a tela a formata e quebraria com ela. */
const exportedAtOf = (file: Record<string, unknown>) => (typeof file.exportedAt === "string" && !Number.isNaN(Date.parse(file.exportedAt)) ? file.exportedAt : null);

/**
 * Reconhece o arquivo escolhido: o completo ou o arquivo próprio de uma área
 * (os de antes do backup único), que vale como um completo com só essa área. A
 * conferência por dentro (tabelas, campos, versões) é de cada área.
 */
export function readBackupFile(input: unknown): BackupSource {
  if (!isRecord(input)) {
    return { ok: false, message: NOT_A_BACKUP };
  }

  const format = currentFormatName(input.format);
  const own = BACKUP_AREAS.find((area) => area.format === format);

  if (own) {
    return { ok: true, kind: own.key, exportedAt: exportedAtOf(input), areas: { [own.key]: input } };
  }

  if (format !== FULL_BACKUP_FORMAT) {
    return { ok: false, message: NOT_A_BACKUP };
  }

  if (typeof input.version !== "number" || !Number.isInteger(input.version) || input.version < 1) {
    return { ok: false, message: "A versão do backup não é válida." };
  }

  if (input.version > FULL_BACKUP_VERSION) {
    return { ok: false, message: "O backup é de uma versão mais nova do que este aplicativo entende." };
  }

  if (!isRecord(input.areas) || Object.keys(input.areas).length === 0) {
    return { ok: false, message: "O backup não traz nenhuma área." };
  }

  const unknown = Object.keys(input.areas).find((key) => !BACKUP_AREAS.some((area) => area.key === key));

  if (unknown) {
    return { ok: false, message: `A área "${unknown}" do backup não existe neste aplicativo.` };
  }

  const areas: BackupAreas = {};

  for (const area of BACKUP_AREAS) {
    if (!(area.key in input.areas)) {
      continue;
    }

    const file = input.areas[area.key];

    if (!isRecord(file) || currentFormatName(file.format) !== area.format) {
      return { ok: false, message: `A área ${area.label} do backup não é um backup de ${area.label}.` };
    }

    areas[area.key] = file;
  }

  return { ok: true, kind: "completo", exportedAt: exportedAtOf(input), areas };
}

/**
 * O arquivo de uma área, para os scripts do terminal (`pnpm backup:restore`,
 * `family:backup`, `income:backup`): tira-o do arquivo completo ou, se o arquivo
 * já é o próprio da área, devolve-o como está. A conferência da área recusa o
 * que não for dela.
 */
export function areaFileOf(input: unknown, key: BackupAreaKey): unknown {
  return isRecord(input) && currentFormatName(input.format) === FULL_BACKUP_FORMAT && isRecord(input.areas) ? input.areas[key] : input;
}
