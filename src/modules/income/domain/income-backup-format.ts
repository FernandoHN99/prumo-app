import type { BackupGroup } from "@/modules/backup/domain/backup-groups";

// Backup de Recebimentos (spec 092): um arquivo próprio, separado do backup da
// carteira e do de Gastos familiares. Restaurar um nunca apaga os outros. O
// arquivo leva só os dados do usuário, sem o usuário, e nunca concessões,
// papéis ou dados de outra área. Formato: docs/backup-format.md.

export const INCOME_BACKUP_FORMAT = "prumo-recebimentos";
export const INCOME_BACKUP_VERSION = 8;
/** O arquivo com só alguns grupos da área (spec 145): as tabelas da versão 8, mais `groups`. A próxima mudança de formato pula este número. */
export const INCOME_BACKUP_PARTIAL_VERSION = 9;

/**
 * Versões que a restauração aceita. A 1 (spec 092) não tem `incomeHourRecords`
 * (`INCOME_BACKUP_TABLE_SINCE`) e as versões 1 e 2 não têm `taxable` nos
 * holerites: a conversão o preenche pelo tipo, como a regra era antes (spec 095).
 * Até a 3 não há horas extras (spec 098): as tabelas de horas extras ficam
 * vazias e as horas declaradas e trabalhadas das linhas do holerite, que nunca
 * foram preenchidas, saem (com valor, o arquivo é recusado). A versão 5 (spec
 * 100) acrescenta `incomeEntries`, as outras entradas do mês, e a 6 (spec 103)
 * `incomeDocuments`, os dados dos PDFs anexados (o arquivo fica no armazenamento
 * privado, fora do backup); nas versões anteriores as tabelas valem como vazias.
 * A versão 7 (spec 107) leva o líquido para cada holerite (`netSalary`) e o VA/VR
 * recebido para as entradas (`MEAL_VOUCHER`); `incomeMonths` perde `netIncome` e
 * `mealVoucher`, e os arquivos das versões 1 a 6 são convertidos na restauração
 * (`domain/income-backup-legacy.ts`). A versão 8 (spec 131) acrescenta os holerites
 * transcritos (`incomeStatements` e `incomeStatementLines`), vazios nos arquivos anteriores.
 */
export const INCOME_BACKUP_ACCEPTED_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, INCOME_BACKUP_VERSION];

/** Tabelas na ordem de gravação: cada uma depois das que ela referencia. */
export const INCOME_BACKUP_TABLES = [
  { key: "incomeMonths", label: "Meses" },
  { key: "incomePayslips", label: "Holerites" },
  { key: "incomeEntries", label: "Entradas" },
  { key: "incomeDocuments", label: "PDFs anexados" },
  { key: "incomeHourRecords", label: "Horas do holerite" },
  { key: "incomeStatements", label: "Holerites transcritos" },
  { key: "incomeStatementLines", label: "Linhas dos holerites" },
  { key: "overtimeRules", label: "Regras das horas extras" },
  { key: "overtimeMonths", label: "Meses de horas extras" },
  { key: "overtimeDays", label: "Dias das folhas" },
  { key: "overtimePayments", label: "Pagamentos das horas extras" },
] as const;

export type IncomeBackupTableKey = (typeof INCOME_BACKUP_TABLES)[number]["key"];

/** As partes que se exportam e se restauram sozinhas (spec 145). */
export const INCOME_BACKUP_GROUPS = [
  {
    key: "income",
    label: "Recebimentos",
    tables: ["incomeMonths", "incomePayslips", "incomeEntries", "incomeDocuments", "incomeHourRecords", "incomeStatements", "incomeStatementLines"],
  },
  { key: "overtime", label: "Horas extras", tables: ["overtimeRules", "overtimeMonths", "overtimeDays", "overtimePayments"] },
] as const satisfies readonly BackupGroup<IncomeBackupTableKey>[];

/**
 * A versão em que cada tabela entrou no arquivo. Num arquivo mais antigo ela vale como vazia; da versão dela em diante é
 * obrigatória, porque restaurar sem ela apagaria os dados (spec 145).
 */
export const INCOME_BACKUP_TABLE_SINCE: Record<IncomeBackupTableKey, number> = {
  incomeMonths: 1,
  incomePayslips: 1,
  incomeHourRecords: 2,
  overtimeRules: 4,
  overtimeMonths: 4,
  overtimeDays: 4,
  overtimePayments: 4,
  incomeEntries: 5,
  incomeDocuments: 6,
  incomeStatements: 8,
  incomeStatementLines: 8,
};

export type IncomeBackupRow = Record<string, unknown>;

export type IncomeBackupFile = {
  format: typeof INCOME_BACKUP_FORMAT;
  /** A versão do arquivo; a exportação sempre grava a atual. */
  version: number;
  exportedAt: string;
  /** Só no arquivo parcial (`INCOME_BACKUP_PARTIAL_VERSION`), que traz apenas as tabelas destes grupos. */
  groups?: string[];
  tables: Record<IncomeBackupTableKey, IncomeBackupRow[]>;
};

export type IncomeBackupCounts = Record<IncomeBackupTableKey, number>;

export type IncomeBackupPreview = {
  exportedAt: string;
  version: number;
  /** Primeiro e último mês do arquivo, AAAA-MM. */
  firstMonth: string | null;
  lastMonth: string | null;
  file: IncomeBackupCounts;
  current: IncomeBackupCounts;
  warnings?: string[];
  /** PDFs que não estão guardados nesta conta: só voltam se o backup os trouxer (.zip, spec 138). */
  fileWarnings?: { group: string; message: string }[];
};

export type IncomeRestoreResponse =
  | { state: "checked"; preview: IncomeBackupPreview }
  | { state: "restored"; counts: IncomeBackupCounts }
  | { state: "invalid"; message: string };

/** prumo-recebimentos-AAAA-MM-DD-HHMM.json, em UTC. */
export function incomeBackupFileName(date: Date) {
  const stamp = date.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  return `${INCOME_BACKUP_FORMAT}-${stamp}.json`;
}
