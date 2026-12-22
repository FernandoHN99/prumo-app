import { randomUUID } from "node:crypto";

import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { INCOME_RESTORE_LOCK_KEY } from "@/lib/advisory-locks";
import { decimalToCents, MAX_AMOUNT_CENTS } from "@/lib/money";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import { firstStored, inBatches, isStorageKey } from "@/modules/documents/domain/storage";
import { SCOPED_USER } from "@/lib/user-db";
import { chooseGroups, partialGroups, shrunkTable, tablesOfGroups, undeclaredTable } from "@/modules/backup/domain/backup-groups";
import { BACKUP_FORMAT } from "@/modules/backup/domain/backup-format";
import { currentFormatName } from "@/modules/backup/domain/format-name";
import { FAMILY_BACKUP_FORMAT } from "@/modules/family-expenses/domain/family-backup-format";
import { getIncomeContext, getIncomeDb, IncomeEditError } from "@/modules/income/application/income-db";
import {
  INCOME_BACKUP_ACCEPTED_VERSIONS,
  INCOME_BACKUP_FORMAT,
  INCOME_BACKUP_GROUPS,
  INCOME_BACKUP_PARTIAL_VERSION,
  INCOME_BACKUP_TABLE_SINCE,
  INCOME_BACKUP_TABLES,
  INCOME_BACKUP_VERSION,
  type IncomeBackupCounts,
  type IncomeBackupFile,
  type IncomeBackupPreview,
  type IncomeBackupRow,
  type IncomeBackupTableKey,
} from "@/modules/income/domain/income-backup-format";
import { defaultTaxable, INCOME_ENTRY_KINDS, PAYSLIP_KINDS, PAYSLIP_PROBLEMS, payslipProblem, type PayslipKind } from "@/modules/income/domain/income";
import { LegacyBackupConversionError, upgradeLegacyIncomeTables } from "@/modules/income/domain/income-backup-legacy";
import { HOUR_KINDS, MAX_MONTH_HOURS } from "@/modules/income/domain/income-hours";
import { DAY_TYPES, MAX_PERCENT } from "@/modules/income/domain/overtime";
import { MAX_STATEMENT_LINES, PAYSLIP_COLUMNS } from "@/modules/income/domain/payslip-statement";

// Backup de Recebimentos (spec 092; horas extras desde a versão 4, spec 098). A exportação lê os dados do usuário numa
// leitura consistente; a restauração substitui só as tabelas desta área, numa
// transação: a carteira, Gastos familiares e as concessões não mudam. A
// conferência é estrita: campo ou tabela desconhecidos, valores fora das regras
// e referências quebradas recusam o arquivo antes de gravar.

type Transaction = Prisma.TransactionClient;

export class IncomeBackupValidationError extends Error {}

const uuid = z.string().uuid();
const instant = z.string().refine((value) => !Number.isNaN(Date.parse(value)), "data inválida");
/** Data de uma coluna DATE: AAAA-MM-DD, com ou sem a meia-noite UTC exportada. */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/, "data inválida");
const monthStart = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01(T00:00:00(\.000)?Z)?$/, "mês inválido");

function decimal(minimumCents: number, maximumCents = MAX_AMOUNT_CENTS) {
  return z.string().refine((value) => {
    try {
      const cents = decimalToCents(value);
      return cents >= minimumCents && cents <= maximumCents;
    } catch {
      return false;
    }
  }, "valor inválido");
}

const optionalValue = decimal(0).nullable();
/** Saída do mês: pode ser negativa, como um estorno (spec 099). */
const optionalSpend = decimal(-MAX_AMOUNT_CENTS).nullable();
/** Horas com duas casas, de 0 às 744 de um mês de 31 dias. */
const monthHours = decimal(0, MAX_MONTH_HOURS * 100);
const optionalHours = monthHours.nullable();
const percent = z.number().int().min(0).max(MAX_PERCENT);

const ROW_SCHEMAS = {
  incomeMonths: z
    .object({
      id: uuid,
      month: monthStart,
      cardSpend: optionalSpend,
      pixSpend: optionalSpend,
      mealVoucherSpend: optionalSpend,
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  incomePayslips: z
    .object({
      id: uuid,
      incomeMonthId: uuid,
      kind: z.enum(PAYSLIP_KINDS),
      label: z.string().trim().max(60).nullable(),
      employer: z.string().trim().min(1).max(80),
      startsOn: day,
      endsOn: day,
      grossSalary: decimal(1),
      netSalary: decimal(0),
      prorated: z.boolean(),
      taxable: z.boolean(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  incomeEntries: z
    .object({
      id: uuid,
      incomeMonthId: uuid,
      kind: z.enum(INCOME_ENTRY_KINDS),
      label: z.string().trim().max(60).nullable(),
      amount: decimal(1),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict()
    .refine((row) => row.kind !== "OTHER" || (row.label ?? "") !== "", { message: "label", path: ["label"] }),
  incomeDocuments: z
    .object({
      id: uuid,
      incomeMonthId: uuid.nullable(),
      kind: z.enum(["PAYSLIP"]),
      name: z.string().trim().min(1).max(120),
      sizeBytes: z.number().int().min(1).max(2_097_152),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      storage: z.enum(["disk", "r2"]),
      storageKey: z.string().refine(isStorageKey, "caminho inválido"),
      createdAt: instant,
    })
    .strict(),
  incomeHourRecords: z
    .object({
      id: uuid,
      incomeMonthId: uuid,
      kind: z.enum(HOUR_KINDS),
      paidHours: optionalHours,
      paidAmount: optionalValue,
      note: z.string().trim().max(200).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  incomeStatements: z
    .object({
      id: uuid,
      incomeMonthId: uuid,
      employer: z.string().max(120).nullable(),
      reference: z.string().max(40).nullable(),
      paymentDate: day.nullable(),
      earningsTotal: optionalValue,
      deductionsTotal: optionalValue,
      netTotal: optionalValue,
      sourceName: z.string().max(120).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  incomeStatementLines: z
    .object({
      id: uuid,
      statementId: uuid,
      position: z.number().int().min(0).max(MAX_STATEMENT_LINES - 1),
      code: z.string().max(20).nullable(),
      description: z.string().min(1).max(120),
      quantity: z.string().max(30).nullable(),
      amount: decimal(0),
      column: z.enum(PAYSLIP_COLUMNS),
      createdAt: instant,
    })
    .strict(),
  overtimeRules: z
    .object({
      id: uuid,
      effectiveFrom: monthStart,
      dailyHours: decimal(100, 1200),
      weekdayPercent: percent,
      weekdayBeyondPercent: percent,
      saturdayPercent: percent,
      sundayPercent: percent,
      holidayPercent: percent,
      usualDailyLimit: decimal(0, 1600).nullable(),
      exceptionalDailyLimit: decimal(0, 1600).nullable(),
      netShortfall: z.boolean(),
      note: z.string().trim().max(300).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  overtimeMonths: z
    .object({
      id: uuid,
      month: monthStart,
      startsOn: day,
      endsOn: day,
      source: z.enum(["IMPORT", "MANUAL"]),
      weekdayHours: monthHours,
      weekdayBeyondHours: monthHours,
      saturdayHours: monthHours,
      sundayHours: monthHours,
      holidayHours: monthHours,
      shortfallHours: monthHours,
      compensatedHours: monthHours,
      sourceName: z.string().trim().max(200).nullable(),
      importWarnings: z.array(z.string().max(400)).max(40),
      note: z.string().trim().max(500).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  overtimeDays: z
    .object({
      id: uuid,
      overtimeMonthId: uuid,
      date: day,
      hours: decimal(0, 2400),
      dayType: z.enum(DAY_TYPES),
      manualType: z.boolean(),
      activity: z.string().max(300).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  overtimePayments: z
    .object({
      id: uuid,
      overtimeMonthId: uuid,
      paymentMonth: monthStart,
      hours50: monthHours,
      hours75: monthHours,
      hours100: monthHours,
      note: z.string().trim().max(500).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
} satisfies Record<IncomeBackupTableKey, z.ZodType>;

const MODELS: Record<IncomeBackupTableKey, { model: string; table: string }> = {
  incomeMonths: { model: "incomeMonth", table: "income_months" },
  incomePayslips: { model: "incomePayslip", table: "income_payslips" },
  incomeEntries: { model: "incomeEntry", table: "income_entries" },
  incomeDocuments: { model: "incomeDocument", table: "income_documents" },
  incomeHourRecords: { model: "incomeHourRecord", table: "income_hour_records" },
  incomeStatements: { model: "incomeStatement", table: "income_statements" },
  incomeStatementLines: { model: "incomeStatementLine", table: "income_statement_lines" },
  overtimeRules: { model: "overtimeRule", table: "overtime_rules" },
  overtimeMonths: { model: "overtimeMonth", table: "overtime_months" },
  overtimeDays: { model: "overtimeDay", table: "overtime_days" },
  overtimePayments: { model: "overtimePayment", table: "overtime_payments" },
};

const REFERENCES: Record<IncomeBackupTableKey, Record<string, IncomeBackupTableKey>> = {
  incomeMonths: {},
  incomePayslips: { incomeMonthId: "incomeMonths" },
  incomeEntries: { incomeMonthId: "incomeMonths" },
  incomeDocuments: { incomeMonthId: "incomeMonths" },
  incomeHourRecords: { incomeMonthId: "incomeMonths" },
  incomeStatements: { incomeMonthId: "incomeMonths" },
  incomeStatementLines: { statementId: "incomeStatements" },
  overtimeRules: {},
  overtimeMonths: {},
  overtimeDays: { overtimeMonthId: "overtimeMonths" },
  overtimePayments: { overtimeMonthId: "overtimeMonths" },
};

type Delegate = {
  findMany(args: { orderBy: { id: "asc" } }): Promise<IncomeBackupRow[]>;
  createMany(args: { data: IncomeBackupRow[] }): Promise<{ count: number }>;
  deleteMany(): Promise<{ count: number }>;
  count(): Promise<number>;
};

function delegate(client: Transaction, key: IncomeBackupTableKey) {
  return (client as unknown as Record<string, Delegate>)[MODELS[key].model];
}

/**
 * Colunas que ainda existem no banco, mas saíram do formato (spec 107): o líquido e o VA/VR do mês
 * antes da conversão. O banco as guarda só para conferência; o backup nunca as leva.
 */
const LEGACY_COLUMNS: Partial<Record<IncomeBackupTableKey, readonly string[]>> = {
  incomeMonths: ["netIncome", "mealVoucher"],
};

function serialize(row: IncomeBackupRow, key: IncomeBackupTableKey) {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([field]) => field !== "userId" && !LEGACY_COLUMNS[key]?.includes(field))
      .map(([field, value]) => [
        field,
        value instanceof Date ? value.toISOString() : Prisma.Decimal.isDecimal(value) ? (value as Prisma.Decimal).toString() : value,
      ]),
  );
}

/** Os recebimentos do usuário da sessão, numa leitura consistente; com `groups`, só os destes grupos (spec 145). */
export async function exportIncomeBackup(now = new Date(), groups?: readonly string[]): Promise<IncomeBackupFile> {
  const prisma = await getIncomeDb();
  const partial = groups ? partialGroups(INCOME_BACKUP_GROUPS, groups) : [];
  const wanted = tablesOfGroups(INCOME_BACKUP_GROUPS, partial.length > 0 ? partial : INCOME_BACKUP_GROUPS.map(({ key }) => key));
  const tables = await (prisma as PrismaClient).$transaction(
    async (transaction) => {
      const result = {} as Record<IncomeBackupTableKey, IncomeBackupRow[]>;

      for (const { key } of INCOME_BACKUP_TABLES.filter((table) => wanted.has(table.key))) {
        result[key] = (await delegate(transaction, key).findMany({ orderBy: { id: "asc" } })).map((row) => serialize(row, key));
      }

      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 60_000 },
  );

  return partial.length > 0
    ? { format: INCOME_BACKUP_FORMAT, version: INCOME_BACKUP_PARTIAL_VERSION, exportedAt: now.toISOString(), groups: partial, tables }
    : { format: INCOME_BACKUP_FORMAT, version: INCOME_BACKUP_VERSION, exportedAt: now.toISOString(), tables };
}

type ParsedBackup = {
  file: IncomeBackupFile;
  rows: Record<IncomeBackupTableKey, IncomeBackupRow[]>;
  /** Meses (AAAA-MM) de um arquivo antigo cujo líquido, com mais de um holerite, ficou em um só (spec 107). */
  splitMonths: string[];
  /** Os grupos a trocar; as tabelas dos outros ficam vazias em `rows`. */
  chosen: readonly string[];
};

/**
 * Confere o arquivo inteiro e devolve as linhas prontas para gravar. `requested`: os grupos a restaurar, entre os do
 * arquivo; sem ele, todos os que o arquivo traz (spec 145).
 */
export function parseIncomeBackup(input: unknown, requested?: unknown): ParsedBackup {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new IncomeBackupValidationError("O arquivo não é um backup de Renda.");
  }

  const candidate = input as Record<string, unknown>;

  const format = currentFormatName(candidate.format);

  if (format !== INCOME_BACKUP_FORMAT) {
    throw new IncomeBackupValidationError(
      format === BACKUP_FORMAT
        ? "Este é o backup da carteira de Investimentos: restaure-o na Configuração."
        : format === FAMILY_BACKUP_FORMAT
          ? "Este é o backup de Gastos familiares: restaure-o na página dessa área."
          : "O arquivo não é um backup de Renda.",
    );
  }

  const partial = candidate.version === INCOME_BACKUP_PARTIAL_VERSION;

  if (typeof candidate.version !== "number" || !(partial || INCOME_BACKUP_ACCEPTED_VERSIONS.includes(candidate.version))) {
    throw new IncomeBackupValidationError(
      typeof candidate.version === "number" && candidate.version > INCOME_BACKUP_PARTIAL_VERSION
        ? "O backup é de uma versão mais nova do aplicativo."
        : "O backup não informa uma versão conhecida do formato.",
    );
  }

  const fileVersion = candidate.version;
  const choice = chooseGroups(INCOME_BACKUP_GROUPS, { declared: candidate.groups, partial, requested });

  if (!choice.ok) {
    throw new IncomeBackupValidationError(choice.message);
  }

  if (typeof candidate.exportedAt !== "string" || Number.isNaN(Date.parse(candidate.exportedAt))) {
    throw new IncomeBackupValidationError("O backup não informa quando foi exportado.");
  }

  const tables = candidate.tables;

  if (!tables || typeof tables !== "object" || Array.isArray(tables)) {
    throw new IncomeBackupValidationError("O backup não tem as tabelas de dados.");
  }

  const known = new Set<string>(INCOME_BACKUP_TABLES.map((table) => table.key));
  const unknownTable = Object.keys(tables).find((key) => !known.has(key));

  if (unknownTable) {
    throw new IncomeBackupValidationError(`O backup tem dados que esta área não conhece (${unknownTable}).`);
  }

  const undeclared = partial ? undeclaredTable(INCOME_BACKUP_GROUPS, choice.inFile, tables) : undefined;

  if (undeclared) {
    throw new IncomeBackupValidationError(`O backup traz a tabela ${undeclared}, que não é das partes que ele declara.`);
  }

  // Antes da conversão, que preenche o que falta: só pode faltar a tabela que a versão do arquivo ainda não tinha ou a de
  // um grupo que o arquivo parcial não declara.
  const inFile = tablesOfGroups(INCOME_BACKUP_GROUPS, choice.inFile);
  const missing = INCOME_BACKUP_TABLES.find(({ key }) => inFile.has(key) && fileVersion >= INCOME_BACKUP_TABLE_SINCE[key] && ((tables as Record<string, unknown>)[key] ?? null) === null);

  if (missing) {
    throw new IncomeBackupValidationError(`O backup não traz a tabela ${missing.key}.`);
  }

  // Até a versão 6 o líquido e o VA/VR eram do mês; a conversão os leva aos holerites e às entradas (spec 107).
  let source = tables as Record<string, unknown>;
  let splitMonths: string[] = [];

  if (fileVersion < 7) {
    try {
      ({ tables: source, splitMonths } = upgradeLegacyIncomeTables(source));
    } catch (error) {
      if (error instanceof LegacyBackupConversionError) throw new IncomeBackupValidationError(error.message);
      throw error;
    }
  }

  const rows = {} as Record<IncomeBackupTableKey, IncomeBackupRow[]>;

  for (const { key } of INCOME_BACKUP_TABLES) {
    const list = source[key] ?? [];

    if (!Array.isArray(list)) {
      throw new IncomeBackupValidationError(`A tabela ${key} do backup não é uma lista.`);
    }

    rows[key] = list.map((row, index) => {
      const parsed = ROW_SCHEMAS[key].safeParse(convertRow(key, row, fileVersion));

      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path.join(".") || "registro";
        throw new IncomeBackupValidationError(`A linha ${index + 1} de ${key} tem ${field} inválido.`);
      }

      return parsed.data as IncomeBackupRow;
    });
  }

  checkConsistency(rows);
  const chosen = tablesOfGroups(INCOME_BACKUP_GROUPS, choice.chosen);
  const restored = Object.fromEntries(INCOME_BACKUP_TABLES.map(({ key }) => [key, chosen.has(key) ? rows[key] : []])) as typeof rows;
  return {
    file: { format: INCOME_BACKUP_FORMAT, version: fileVersion, exportedAt: candidate.exportedAt, tables: rows },
    rows: prepareRows(restored),
    splitMonths,
    chosen: choice.chosen,
  };
}

/** Linhas das versões antigas no formato atual; a conferência estrita vem depois. */
function convertRow(key: IncomeBackupTableKey, row: unknown, version: number) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return row;
  }

  if (key === "incomePayslips") return withTaxable(row, version);
  if (key === "incomeHourRecords" && version < 4) return withoutWorkedHours(row);
  if (key === "overtimePayments") return withoutPaymentValues(row);
  return row;
}

/**
 * Os primeiros arquivos da versão 4, antes de publicada, guardavam o valor e o
 * DSR de cada pagamento; agora os valores são calculados pela base do holerite.
 * A prévia informa a conversão para que o arquivo original seja preservado.
 */
const PAYMENT_VALUE_KEYS: readonly string[] = ["amount50", "amount75", "amount100", "dsrAmount"];

function withoutPaymentValues(row: object) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !PAYMENT_VALUE_KEYS.includes(key)));
}

/**
 * Conversão das versões 1 e 2: sem `taxable`, o holerite fica tributável salvo
 * 13º e PLR, a regra de antes (spec 095). Da versão 3 em diante o campo é
 * obrigatório e a conferência estrita o cobra.
 */
function withTaxable(row: object, version: number) {
  if (version >= 3 || "taxable" in row) {
    return row;
  }

  const { kind } = row as { kind?: unknown };
  return (PAYSLIP_KINDS as readonly unknown[]).includes(kind) ? { ...row, taxable: defaultTaxable(kind as PayslipKind) } : row;
}

/**
 * Versões 2 e 3: as horas declaradas e trabalhadas saíram da linha do holerite
 * (spec 098), porque são do mês de trabalho. Vazias, somem; com valor, o arquivo
 * é recusado em vez de perder o dado sem avisar.
 */
function withoutWorkedHours(row: object) {
  const { declaredHours, workedHours, ...rest } = row as { declaredHours?: unknown; workedHours?: unknown };

  if ((declaredHours ?? null) !== null || (workedHours ?? null) !== null) {
    throw new IncomeBackupValidationError(
      "O backup tem horas declaradas ou trabalhadas na linha do holerite; elas agora ficam nos meses de horas extras. Lance-as lá e exporte de novo.",
    );
  }

  return rest;
}

const dateOnly = (value: unknown) => String(value).slice(0, 10);

/** Ids únicos, um registro por mês e por tipo de hora, referências presentes e períodos no mês. */
function checkConsistency(rows: Record<IncomeBackupTableKey, IncomeBackupRow[]>) {
  for (const { key } of INCOME_BACKUP_TABLES) {
    const ids = rows[key].map((row) => row.id as string);
    if (new Set(ids).size !== ids.length) {
      throw new IncomeBackupValidationError(`O backup repete ids em ${key}.`);
    }
  }

  const months = rows.incomeMonths.map((row) => dateOnly(row.month));
  if (new Set(months).size !== months.length) {
    throw new IncomeBackupValidationError("O backup tem dois registros para o mesmo mês.");
  }

  const monthById = new Map(rows.incomeMonths.map((row) => [row.id as string, dateOnly(row.month).slice(0, 7)]));

  for (const payslip of rows.incomePayslips) {
    const month = monthById.get(payslip.incomeMonthId as string);

    if (!month) {
      throw new IncomeBackupValidationError("O backup tem incomePayslips apontando para incomeMonths que não existe.");
    }

    const problem = payslipProblem(month, {
      kind: payslip.kind as (typeof PAYSLIP_KINDS)[number],
      label: payslip.label as string | null,
      employer: payslip.employer as string,
      startsOn: dateOnly(payslip.startsOn),
      endsOn: dateOnly(payslip.endsOn),
      grossCents: decimalToCents(payslip.grossSalary as string),
      netCents: decimalToCents(payslip.netSalary as string),
    });

    if (problem) {
      throw new IncomeBackupValidationError(`O backup tem um holerite de ${month} com problema: ${PAYSLIP_PROBLEMS[problem]}`);
    }
  }

  for (const entry of rows.incomeEntries) {
    if (!monthById.has(entry.incomeMonthId as string)) {
      throw new IncomeBackupValidationError("O backup tem incomeEntries apontando para incomeMonths que não existe.");
    }
  }

  const hashes = new Set<string>();

  for (const document of rows.incomeDocuments) {
    if (document.incomeMonthId !== null && !monthById.has(document.incomeMonthId as string)) {
      throw new IncomeBackupValidationError("O backup tem incomeDocuments apontando para incomeMonths que não existe.");
    }

    if (hashes.has(document.sha256 as string)) {
      throw new IncomeBackupValidationError("O backup tem o mesmo PDF anexado duas vezes.");
    }

    hashes.add(document.sha256 as string);
  }

  const hourKeys = new Set<string>();

  for (const record of rows.incomeHourRecords) {
    if (!monthById.has(record.incomeMonthId as string)) {
      throw new IncomeBackupValidationError("O backup tem incomeHourRecords apontando para incomeMonths que não existe.");
    }

    const key = `${record.incomeMonthId as string}:${record.kind as string}`;

    if (hourKeys.has(key)) {
      throw new IncomeBackupValidationError("O backup tem dois registros de horas do mesmo tipo no mesmo mês.");
    }

    hourKeys.add(key);
  }

  const statements = new Set<string>();

  for (const statement of rows.incomeStatements) {
    if (!monthById.has(statement.incomeMonthId as string)) {
      throw new IncomeBackupValidationError("O backup tem incomeStatements apontando para incomeMonths que não existe.");
    }

    statements.add(statement.id as string);
  }

  for (const line of rows.incomeStatementLines) {
    if (!statements.has(line.statementId as string)) {
      throw new IncomeBackupValidationError("O backup tem incomeStatementLines apontando para incomeStatements que não existe.");
    }
  }

  const ruleMonths = rows.overtimeRules.map((row) => dateOnly(row.effectiveFrom));
  if (new Set(ruleMonths).size !== ruleMonths.length) {
    throw new IncomeBackupValidationError("O backup tem duas regras de horas extras a partir do mesmo mês.");
  }

  for (const rule of rows.overtimeRules) {
    const usual = rule.usualDailyLimit === null ? null : decimalToCents(rule.usualDailyLimit as string);
    const exceptional = rule.exceptionalDailyLimit === null ? null : decimalToCents(rule.exceptionalDailyLimit as string);
    if (usual !== null && exceptional !== null && exceptional < usual) {
      throw new IncomeBackupValidationError("O backup tem uma regra de horas extras com o limite excepcional abaixo do habitual.");
    }
  }

  const workMonths = rows.overtimeMonths.map((row) => dateOnly(row.month));
  if (new Set(workMonths).size !== workMonths.length) {
    throw new IncomeBackupValidationError("O backup tem dois meses de horas extras na mesma competência.");
  }

  const periodById = new Map<string, { startsOn: string; endsOn: string }>();

  for (const month of rows.overtimeMonths) {
    const startsOn = dateOnly(month.startsOn);
    const endsOn = dateOnly(month.endsOn);
    const span = (Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000;

    if (span < 0 || span >= 45 || endsOn.slice(0, 7) !== dateOnly(month.month).slice(0, 7)) {
      throw new IncomeBackupValidationError(`O backup tem um mês de horas extras (${dateOnly(month.month).slice(0, 7)}) com período inválido.`);
    }

    periodById.set(month.id as string, { startsOn, endsOn });
  }

  const dayKeys = new Set<string>();

  for (const day of rows.overtimeDays) {
    const period = periodById.get(day.overtimeMonthId as string);

    if (!period) {
      throw new IncomeBackupValidationError("O backup tem overtimeDays apontando para overtimeMonths que não existe.");
    }

    const date = dateOnly(day.date);
    if (date < period.startsOn || date > period.endsOn) {
      throw new IncomeBackupValidationError(`O backup tem o dia ${date} fora do período do mês de horas extras.`);
    }

    const key = `${day.overtimeMonthId as string}:${date}`;
    if (dayKeys.has(key)) {
      throw new IncomeBackupValidationError("O backup repete um dia no mesmo mês de horas extras.");
    }
    dayKeys.add(key);
  }

  const paymentKeys = new Set<string>();

  for (const payment of rows.overtimePayments) {
    if (!periodById.has(payment.overtimeMonthId as string)) {
      throw new IncomeBackupValidationError("O backup tem overtimePayments apontando para overtimeMonths que não existe.");
    }

    const key = `${payment.overtimeMonthId as string}:${dateOnly(payment.paymentMonth)}`;
    if (paymentKeys.has(key)) {
      throw new IncomeBackupValidationError("O backup tem dois pagamentos do mesmo holerite para o mesmo mês de horas extras.");
    }
    paymentKeys.add(key);
  }
}

/** Linhas no formato do Prisma: datas e instantes. */
function prepareRows(rows: Record<IncomeBackupTableKey, IncomeBackupRow[]>) {
  const date = (value: unknown) => new Date(`${dateOnly(value)}T00:00:00.000Z`);

  return {
    incomeMonths: rows.incomeMonths.map((row) => ({
      ...row,
      month: date(row.month),
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    incomePayslips: rows.incomePayslips.map((row) => ({
      ...row,
      label: (row.label as string | null)?.trim() || null,
      startsOn: date(row.startsOn),
      endsOn: date(row.endsOn),
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    incomeEntries: rows.incomeEntries.map((row) => ({
      ...row,
      label: (row.label as string | null)?.trim() || null,
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    incomeDocuments: rows.incomeDocuments.map((row) => ({ ...row, createdAt: new Date(row.createdAt as string) })),
    incomeHourRecords: rows.incomeHourRecords.map((row) => ({
      ...row,
      note: (row.note as string | null)?.trim() || null,
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    incomeStatements: rows.incomeStatements.map((row) => ({
      ...row,
      paymentDate: row.paymentDate === null ? null : date(row.paymentDate),
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    incomeStatementLines: rows.incomeStatementLines.map((row) => ({ ...row, createdAt: new Date(row.createdAt as string) })),
    overtimeRules: rows.overtimeRules.map((row) => ({
      ...row,
      effectiveFrom: date(row.effectiveFrom),
      note: (row.note as string | null)?.trim() || null,
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    overtimeMonths: rows.overtimeMonths.map((row) => ({
      ...row,
      month: date(row.month),
      startsOn: date(row.startsOn),
      endsOn: date(row.endsOn),
      note: (row.note as string | null)?.trim() || null,
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    overtimeDays: rows.overtimeDays.map((row) => ({
      ...row,
      date: date(row.date),
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
    overtimePayments: rows.overtimePayments.map((row) => ({
      ...row,
      paymentMonth: date(row.paymentMonth),
      note: (row.note as string | null)?.trim() || null,
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
  };
}

function countsOf(rows: Record<IncomeBackupTableKey, unknown[]>): IncomeBackupCounts {
  return Object.fromEntries(INCOME_BACKUP_TABLES.map(({ key }) => [key, rows[key].length])) as IncomeBackupCounts;
}

async function currentCounts(client: Transaction): Promise<IncomeBackupCounts> {
  const counts = {} as IncomeBackupCounts;
  for (const { key } of INCOME_BACKUP_TABLES) {
    counts[key] = await delegate(client, key).count();
  }
  return counts;
}

/** Resumo do arquivo ao lado dos recebimentos atuais, sem gravar nada. */
const missingDocumentsWarning = (count: number) =>
  count === 0 ? [] : [count === 1 ? "1 PDF anexado não está guardado nesta conta: o mês volta, sem o arquivo." : `${count} PDFs anexados não estão guardados nesta conta: os meses voltam, sem os arquivos.`];

type DocumentPlace = { storage: string; storageKey: string; bytes: number | null };

const documentKey = (userId: string, id: string) => `users/${userId}/${id}.pdf`;

/**
 * Onde está cada PDF nesta conta (spec 138). O caminho que o arquivo do backup informa só vale dentro da pasta do usuário da
 * sessão: um backup adulterado não abre, nem apaga, o PDF de outra pessoa. Sem achar, vale o caminho padrão do id.
 */
async function locateDocuments(userId: string, documents: readonly { id: string; storageKey?: string | null }[]): Promise<Map<string, DocumentPlace>> {
  const storage = getFileStorage();
  const own = (key: string | null | undefined) => (key?.startsWith(`users/${userId}/`) ? key : null);
  const places = await inBatches(documents, async ({ id, storageKey }) => {
    const found = await firstStored(storage, [own(storageKey), documentKey(userId, id)]);
    return [id, { storage: storage?.kind ?? "disk", storageKey: found?.key ?? documentKey(userId, id), bytes: found?.bytes ?? null }] as const;
  });
  return new Map(places);
}

const documentsOf = (rows: readonly IncomeBackupRow[]) => rows.map((row) => ({ id: row.id as string, storageKey: row.storageKey as string }));

/** Importação com arquivos (spec 138): os ids dos PDFs que faltam guardar nesta conta, ou que estão com outro tamanho. */
export async function missingIncomeFiles(files: readonly { kind: string; id: string; bytes: number }[]): Promise<string[]> {
  const { prisma, userId } = await getIncomeContext();
  const documents = files.filter((file) => file.kind === "document");
  const current = new Map((await prisma.incomeDocument.findMany({ select: { id: true, storageKey: true } })).map((row) => [row.id, row.storageKey]));
  const places = await locateDocuments(userId, documents.map(({ id }) => ({ id, storageKey: current.get(id) })));
  return documents.filter(({ id, bytes }) => places.get(id)?.bytes !== bytes).map(({ id }) => id);
}

/** Guarda um PDF do backup na pasta do usuário da sessão; a linha vem na restauração. */
export async function storeIncomeBackupFile(kind: string, id: string, bytes: Uint8Array): Promise<void> {
  const { userId } = await getIncomeContext();
  const storage = getFileStorage();

  if (!storage) throw new IncomeEditError("O armazenamento de arquivos não está configurado neste servidor.");
  if (kind !== "document" || bytes.length > 2_097_152 || new TextDecoder("latin1").decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new IncomeEditError("O backup tem um PDF que não pode ser guardado.");
  }

  await storage.put(documentKey(userId, id), bytes, "application/pdf");
}

export async function previewIncomeBackup(input: unknown): Promise<IncomeBackupPreview> {
  const { prisma, userId } = await getIncomeContext();
  const { file, splitMonths } = parseIncomeBackup(input);
  const dated = file.tables.incomeMonths.length > 0 ? file.tables.incomeMonths : file.tables.overtimeMonths;
  const months = dated.map((row) => dateOnly(row.month).slice(0, 7)).sort();
  const original = input as { tables: { overtimePayments?: Record<string, unknown>[] } };
  const legacyValues = original.tables.overtimePayments?.some((row) => PAYMENT_VALUE_KEYS.some((key) => key in row));

  return {
    exportedAt: file.exportedAt,
    version: file.version,
    firstMonth: months[0] ?? null,
    lastMonth: months.at(-1) ?? null,
    file: countsOf(file.tables),
    current: await currentCounts(prisma as unknown as Transaction),
    fileWarnings: missingDocumentsWarning([...(await locateDocuments(userId, documentsOf(file.tables.incomeDocuments))).values()].filter((place) => place.bytes === null).length).map((message) => ({ group: "income", message })),
    warnings: [
      ...(legacyValues ? ["Os valores e o DSR dos pagamentos de horas extras serão recalculados pelos holerites. Guarde o arquivo original para consultar os valores registrados nele."] : []),
      ...(file.version < 7
        ? [
            `Este backup é da versão ${file.version}: o líquido de cada mês passa para o holerite de Salário de maior bruto, e o VA/VR recebido vira uma entrada. O total de entradas de cada mês não muda.${
              splitMonths.length > 0 ? ` Com mais de um holerite, o líquido ficou todo em um só: ${[...splitMonths].sort().join(", ")}.` : ""
            }`,
          ]
        : []),
    ],
  };
}

/**
 * Ids do arquivo que outro usuário já usa ganham ids novos, e as referências
 * acompanham. Roda depois de apagar os dados do usuário; a consulta crua vê
 * todas as linhas, de propósito.
 */
async function replaceTakenIds(transaction: Transaction, rows: Record<IncomeBackupTableKey, IncomeBackupRow[]>) {
  const replaced = new Map<IncomeBackupTableKey, Map<string, string>>();
  const result = {} as Record<IncomeBackupTableKey, IncomeBackupRow[]>;

  for (const { key } of INCOME_BACKUP_TABLES) {
    let tableRows = rows[key];

    for (const [field, target] of Object.entries(REFERENCES[key])) {
      const map = replaced.get(target);
      if (map && map.size > 0) {
        tableRows = tableRows.map((row) =>
          typeof row[field] === "string" && map.has(row[field] as string) ? { ...row, [field]: map.get(row[field] as string) } : row,
        );
      }
    }

    const ids = tableRows.map((row) => row.id as string);
    const taken = ids.length
      ? await transaction.$queryRawUnsafe<{ id: string }[]>(
          `SELECT "id"::text AS "id" FROM "${MODELS[key].table}" WHERE "id" = ANY($1::uuid[])`,
          ids,
        )
      : [];
    const map = new Map(taken.map(({ id }) => [id, randomUUID()]));

    if (map.size > 0) {
      tableRows = tableRows.map((row) => (map.has(row.id as string) ? { ...row, id: map.get(row.id as string) } : row));
    }

    replaced.set(key, map);
    result[key] = tableRows;
  }

  return result;
}

/**
 * Substitui os recebimentos do usuário pelos do arquivo, numa transação.
 * Repetir a mesma restauração dá o mesmo resultado. Investimentos, Gastos
 * familiares, concessões e papéis não são tocados. Com `groups`, troca só as
 * tabelas destes grupos e deixa as outras como estão (spec 145).
 */
export async function restoreIncomeBackup(input: unknown, options: { importId?: string; groups?: unknown } = {}): Promise<IncomeBackupCounts> {
  const { prisma, userId } = await getIncomeContext();
  const { file, rows, chosen } = parseIncomeBackup(input, options.groups);
  const replaced = tablesOfGroups(INCOME_BACKUP_GROUPS, chosen);
  const tables = INCOME_BACKUP_TABLES.filter(({ key }) => replaced.has(key));
  const places = await locateDocuments(userId, documentsOf(rows.incomeDocuments));
  rows.incomeDocuments = rows.incomeDocuments.map((row) => {
    const { storage, storageKey } = places.get(row.id as string)!;
    return { ...row, storage, storageKey };
  });
  const importId = options.importId ?? randomUUID();

  return (prisma as PrismaClient).$transaction(
    async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${INCOME_RESTORE_LOCK_KEY})`;

      const before = await currentCounts(transaction);

      for (const { key } of [...tables].reverse()) {
        await delegate(transaction, key).deleteMany();
      }

      const prepared = await replaceTakenIds(transaction, rows);

      for (const { key } of tables) {
        const data = prepared[key].map((row) => ({ ...row, userId: SCOPED_USER }));
        for (let start = 0; start < data.length; start += 1_000) {
          await delegate(transaction, key).createMany({ data: data.slice(start, start + 1_000) });
        }
      }

      const counts = await currentCounts(transaction);
      const expected = countsOf(rows);
      const mismatch = tables.find(({ key }) => counts[key] !== expected[key]);

      const lost = shrunkTable(before, counts, replaced);

      if (lost) {
        throw new Error(`A restauração de parte da área apagou linhas de ${lost}, que não era para mudar.`);
      }

      if (mismatch) {
        throw new Error(
          `A restauração gravou ${counts[mismatch.key]} linhas em ${mismatch.key}, e o backup tem ${expected[mismatch.key]}.`,
        );
      }

      // Histórico de importações (spec 112): uma linha por área, ligadas pelo `importId` da importação.
      await transaction.backupImportLog.create({
        data: { userId: SCOPED_USER, groupId: importId, area: "income", groups: partialGroups(INCOME_BACKUP_GROUPS, chosen), exportedAt: new Date(file.exportedAt), formatVersion: file.version },
      });

      return counts;
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}
