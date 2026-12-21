import { randomUUID } from "node:crypto";

import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { HEALTH_RESTORE_LOCK_KEY } from "@/lib/advisory-locks";
import { SCOPED_USER } from "@/lib/user-db";
import { BACKUP_FORMAT_PREFIX, currentFormatName } from "@/modules/backup/domain/format-name";
import { getHealthDb } from "@/modules/health/application/health-db";
import {
  decimalToMilli,
  DOSE_UNITS,
  isValidDose,
  MAX_NAME_LENGTH,
  MAX_REASON_LENGTH,
  cleanMedicationName,
  normalizeMedicationName,
} from "@/modules/health/domain/dose";
import {
  HEALTH_BACKUP_FORMAT,
  HEALTH_BACKUP_TABLES,
  HEALTH_BACKUP_VERSION,
  type HealthBackupCounts,
  type HealthBackupFile,
  type HealthBackupPreview,
  type HealthBackupRow,
  type HealthBackupTableKey,
} from "@/modules/health/domain/health-backup-format";
import { businessDayOf } from "@/modules/health/domain/time";

// Backup de Saúde (spec 120). A exportação lê os dados do usuário numa leitura consistente; a restauração substitui
// só as tabelas desta área, numa transação: a carteira, Gastos familiares, Recebimentos e as áreas ligadas não
// mudam. A conferência é estrita: campo ou tabela desconhecidos, valores fora das regras e referências quebradas
// recusam o arquivo antes de gravar. Nenhum conteúdo do arquivo (dose, motivo, nome) vai para o log de erros.

type Transaction = Prisma.TransactionClient;

export class HealthBackupValidationError extends Error {}

const uuid = z.string().uuid();
/** Instante com o fuso explícito, como o arquivo exportado: sem ele a hora dependeria do fuso do servidor. */
const instant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/, "data inválida")
  .refine((value) => !Number.isNaN(Date.parse(value)), "data inválida");
/** Dose como o banco a exporta ("0.250", "0.25", "10"): positiva, até 99.999 e até três casas. */
const doseText = z.string().refine((value) => {
  try {
    return /^\d+(\.\d{1,3})?$/.test(value) && isValidDose(decimalToMilli(value));
  } catch {
    return false;
  }
}, "dose inválida");

const ROW_SCHEMAS = {
  medications: z
    .object({
      id: uuid,
      name: z.string().refine((value) => {
        const clean = cleanMedicationName(value);
        return clean.length >= 1 && clean.length <= MAX_NAME_LENGTH;
      }, "nome inválido"),
      normalizedName: z.string().optional(),
      defaultDose: doseText,
      unit: z.enum(DOSE_UNITS),
      archivedAt: instant.nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
  medicationDoses: z
    .object({
      id: uuid,
      medicationId: uuid,
      takenAt: instant
        .refine((value) => Date.parse(value) >= Date.parse("2000-01-01T00:00:00Z"), "data anterior a 2000")
        // A mesma regra da tela: nenhuma dose no futuro (cinco minutos de folga do relógio).
        .refine((value) => Date.parse(value) <= Date.now() + 5 * 60 * 1000, "data no futuro"),
      amount: doseText,
      reason: z.string().max(MAX_REASON_LENGTH).nullable(),
      createdAt: instant,
      updatedAt: instant,
    })
    .strict(),
} satisfies Record<HealthBackupTableKey, z.ZodType>;

const MODELS: Record<HealthBackupTableKey, { model: "medication" | "medicationDose"; table: string }> = {
  medications: { model: "medication", table: "medications" },
  medicationDoses: { model: "medicationDose", table: "medication_doses" },
};

const REFERENCES: Record<HealthBackupTableKey, Record<string, HealthBackupTableKey>> = {
  medications: {},
  medicationDoses: { medicationId: "medications" },
};

type Delegate = {
  findMany(args: { orderBy: { id: "asc" } }): Promise<HealthBackupRow[]>;
  createMany(args: { data: HealthBackupRow[] }): Promise<{ count: number }>;
  deleteMany(): Promise<{ count: number }>;
  count(): Promise<number>;
};

function delegate(client: Transaction, key: HealthBackupTableKey) {
  return (client as unknown as Record<string, Delegate>)[MODELS[key].model];
}

function serialize(row: HealthBackupRow) {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([field]) => field !== "userId")
      .map(([field, value]) => [
        field,
        value instanceof Date ? value.toISOString() : Prisma.Decimal.isDecimal(value) ? (value as Prisma.Decimal).toFixed(3) : value,
      ]),
  );
}

/** Os remédios e as doses do usuário da sessão, numa leitura consistente. */
export async function exportHealthBackup(now = new Date()): Promise<HealthBackupFile> {
  const prisma = await getHealthDb();
  const tables = await (prisma as PrismaClient).$transaction(
    async (transaction) => {
      const result = {} as Record<HealthBackupTableKey, HealthBackupRow[]>;

      for (const { key } of HEALTH_BACKUP_TABLES) {
        result[key] = (await delegate(transaction, key).findMany({ orderBy: { id: "asc" } })).map(serialize);
      }

      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 60_000 },
  );

  return { format: HEALTH_BACKUP_FORMAT, version: HEALTH_BACKUP_VERSION, exportedAt: now.toISOString(), tables };
}

type ParsedBackup = { file: HealthBackupFile; rows: Record<HealthBackupTableKey, HealthBackupRow[]> };

/** Confere o arquivo inteiro e devolve as linhas prontas para gravar. */
export function parseHealthBackup(input: unknown): ParsedBackup {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HealthBackupValidationError("O arquivo não é um backup de Saúde.");
  }

  const candidate = input as Record<string, unknown>;

  const format = currentFormatName(candidate.format);

  if (format !== HEALTH_BACKUP_FORMAT) {
    throw new HealthBackupValidationError(
      typeof format === "string" && format.startsWith(`${BACKUP_FORMAT_PREFIX}-`)
        ? "Este é o backup de outra área: restaure-o na Configuração, pela área dele."
        : "O arquivo não é um backup de Saúde.",
    );
  }

  if (candidate.version !== HEALTH_BACKUP_VERSION) {
    throw new HealthBackupValidationError(
      typeof candidate.version === "number" && candidate.version > HEALTH_BACKUP_VERSION
        ? "O backup é de uma versão mais nova do aplicativo."
        : "O backup não informa uma versão conhecida do formato.",
    );
  }

  if (typeof candidate.exportedAt !== "string" || Number.isNaN(Date.parse(candidate.exportedAt))) {
    throw new HealthBackupValidationError("O backup não informa quando foi exportado.");
  }

  const tables = candidate.tables;

  if (!tables || typeof tables !== "object" || Array.isArray(tables)) {
    throw new HealthBackupValidationError("O backup não tem as tabelas de dados.");
  }

  const known = new Set<string>(HEALTH_BACKUP_TABLES.map((table) => table.key));
  const unknownTable = Object.keys(tables).find((key) => !known.has(key));

  if (unknownTable) {
    throw new HealthBackupValidationError(`O backup tem dados que esta área não conhece (${unknownTable}).`);
  }

  const rows = {} as Record<HealthBackupTableKey, HealthBackupRow[]>;

  for (const { key } of HEALTH_BACKUP_TABLES) {
    // As duas tabelas são obrigatórias: um arquivo sem uma delas apagaria os dados dela ao restaurar.
    const list = (tables as Record<string, unknown>)[key];

    if (!Array.isArray(list)) {
      throw new HealthBackupValidationError(`O backup não traz a tabela ${key}.`);
    }

    rows[key] = list.map((row, index) => {
      const parsed = ROW_SCHEMAS[key].safeParse(row);

      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path.join(".") || "registro";
        throw new HealthBackupValidationError(`A linha ${index + 1} de ${key} tem ${field} inválido.`);
      }

      return parsed.data as HealthBackupRow;
    });
  }

  checkConsistency(rows);
  return {
    file: { format: HEALTH_BACKUP_FORMAT, version: HEALTH_BACKUP_VERSION, exportedAt: candidate.exportedAt, tables: rows },
    rows: prepareRows(rows),
  };
}

/** Ids únicos, nomes únicos (sem diferenciar caixa e acento) e toda dose apontando para um remédio do arquivo. */
function checkConsistency(rows: Record<HealthBackupTableKey, HealthBackupRow[]>) {
  for (const { key } of HEALTH_BACKUP_TABLES) {
    const ids = rows[key].map((row) => row.id as string);
    if (new Set(ids).size !== ids.length) {
      throw new HealthBackupValidationError(`O backup repete ids em ${key}.`);
    }
  }

  const names = rows.medications.map((row) => normalizeMedicationName(row.name as string));
  if (new Set(names).size !== names.length) {
    throw new HealthBackupValidationError("O backup tem dois remédios com o mesmo nome.");
  }

  for (const [key, references] of Object.entries(REFERENCES) as [HealthBackupTableKey, Record<string, HealthBackupTableKey>][]) {
    for (const [field, target] of Object.entries(references)) {
      const targets = new Set(rows[target].map((row) => row.id));
      if (rows[key].some((row) => !targets.has(row[field]))) {
        throw new HealthBackupValidationError(`O backup tem ${key} apontando para ${target} que não existe.`);
      }
    }
  }
}

/** Linhas no formato do Prisma: datas, doses e nomes normalizados. */
function prepareRows(rows: Record<HealthBackupTableKey, HealthBackupRow[]>) {
  return {
    medications: rows.medications.map((row) => {
      const name = cleanMedicationName(row.name as string);

      return {
        id: row.id,
        name,
        normalizedName: normalizeMedicationName(name),
        defaultDose: row.defaultDose,
        unit: row.unit,
        archivedAt: row.archivedAt === null ? null : new Date(row.archivedAt as string),
        createdAt: new Date(row.createdAt as string),
        updatedAt: new Date(row.updatedAt as string),
      };
    }),
    medicationDoses: rows.medicationDoses.map((row) => ({
      ...row,
      takenAt: new Date(row.takenAt as string),
      createdAt: new Date(row.createdAt as string),
      updatedAt: new Date(row.updatedAt as string),
    })),
  };
}

function countsOf(rows: Record<HealthBackupTableKey, unknown[]>): HealthBackupCounts {
  return Object.fromEntries(HEALTH_BACKUP_TABLES.map(({ key }) => [key, rows[key].length])) as HealthBackupCounts;
}

async function currentCounts(client: Transaction): Promise<HealthBackupCounts> {
  const counts = {} as HealthBackupCounts;
  for (const { key } of HEALTH_BACKUP_TABLES) {
    counts[key] = await delegate(client, key).count();
  }
  return counts;
}

/** Resumo do arquivo ao lado dos dados atuais, sem gravar nada. */
export async function previewHealthBackup(input: unknown): Promise<HealthBackupPreview> {
  const prisma = await getHealthDb();
  const { file } = parseHealthBackup(input);
  const days = file.tables.medicationDoses.map((dose) => businessDayOf(new Date(dose.takenAt as string))).sort();

  return {
    exportedAt: file.exportedAt,
    version: file.version,
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    file: countsOf(file.tables),
    current: await currentCounts(prisma as unknown as Transaction),
  };
}

/**
 * Ids do arquivo que outro usuário já usa ganham ids novos, e as referências acompanham. Roda depois de apagar os
 * dados do usuário; a consulta crua vê todas as linhas, de propósito.
 */
async function replaceTakenIds(transaction: Transaction, rows: Record<HealthBackupTableKey, HealthBackupRow[]>) {
  const replaced = new Map<HealthBackupTableKey, Map<string, string>>();
  const result = {} as Record<HealthBackupTableKey, HealthBackupRow[]>;

  for (const { key } of HEALTH_BACKUP_TABLES) {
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
 * Substitui os remédios e as doses do usuário pelos do arquivo, numa transação. Repetir a mesma restauração dá o mesmo
 * resultado: o lote não se duplica. As demais áreas, as concessões e os papéis não são tocados.
 */
export async function restoreHealthBackup(input: unknown, options: { importId?: string } = {}): Promise<HealthBackupCounts> {
  const prisma = await getHealthDb();
  const { file, rows } = parseHealthBackup(input);
  const importId = options.importId ?? randomUUID();

  return (prisma as PrismaClient).$transaction(
    async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${HEALTH_RESTORE_LOCK_KEY})`;

      for (const { key } of [...HEALTH_BACKUP_TABLES].reverse()) {
        await delegate(transaction, key).deleteMany();
      }

      const prepared = await replaceTakenIds(transaction, rows);

      for (const { key } of HEALTH_BACKUP_TABLES) {
        const data = prepared[key].map((row) => ({ ...row, userId: SCOPED_USER }));
        for (let start = 0; start < data.length; start += 1_000) {
          await delegate(transaction, key).createMany({ data: data.slice(start, start + 1_000) });
        }
      }

      const counts = await currentCounts(transaction);
      const expected = countsOf(rows);
      const mismatch = HEALTH_BACKUP_TABLES.find(({ key }) => counts[key] !== expected[key]);

      if (mismatch) {
        throw new Error(`A restauração gravou ${counts[mismatch.key]} linhas em ${mismatch.key}, e o backup tem ${expected[mismatch.key]}.`);
      }

      // Histórico de importações (spec 112): uma linha por área, ligadas pelo `importId` da importação.
      await transaction.backupImportLog.create({
        data: { userId: SCOPED_USER, groupId: importId, area: "health", exportedAt: new Date(file.exportedAt), formatVersion: file.version },
      });

      return counts;
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}
