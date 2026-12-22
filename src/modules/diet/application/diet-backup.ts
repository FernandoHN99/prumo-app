import { randomUUID } from "node:crypto";

import { z } from "zod";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { DIET_RESTORE_LOCK_KEY } from "@/lib/advisory-locks";
import { SCOPED_USER } from "@/lib/user-db";
import { chooseGroups, partialGroups, shrunkTable, tablesOfGroups, undeclaredTable } from "@/modules/backup/domain/backup-groups";
import { BACKUP_FORMAT_PREFIX, currentFormatName } from "@/modules/backup/domain/format-name";
import { DietEditError, getDietContext } from "@/modules/diet/application/diet-db";
import { DIET_UNITS, EVENT_CATEGORIES, NUTRITION_SOURCES, PHASE_KINDS, PLAN_KINDS, POSES } from "@/modules/diet/application/diet-input";
import { dateOnlyToDate, dateToDateOnly, isDateOnly } from "@/modules/diet/domain/dates";
import {
  DIET_BACKUP_FORMAT,
  DIET_BACKUP_GROUPS,
  DIET_BACKUP_PARTIAL_VERSION,
  DIET_BACKUP_SINCE_V2,
  DIET_BACKUP_TABLES,
  DIET_BACKUP_VERSION,
  type DietBackupCounts,
  type DietBackupFile,
  type DietBackupPreview,
  type DietBackupRow,
  type DietBackupTableKey,
} from "@/modules/diet/domain/diet-backup-format";
import { detectImage, isPdf, MAX_PDF_BYTES, MAX_PHOTO_BYTES, photoKey, planFileKey, type PhotoType } from "@/modules/diet/domain/files";
import { overlappingPhase } from "@/modules/diet/domain/phases";
import { cleanLine, LIMITS, normalizeLabel } from "@/modules/diet/domain/text";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import { firstStored, inBatches } from "@/modules/documents/domain/storage";

// Backup da Dieta (spec 137), no padrão da Saúde: exporta numa leitura consistente e restaura numa transação, só as
// tabelas desta área. A conferência é estrita e acontece inteira antes de gravar; nenhum conteúdo vai para o log.
//
// Fotos e PDFs: o arquivo nunca traz o caminho no armazenamento. Na restauração o caminho é refeito com o usuário da
// sessão, então um backup adulterado não aponta para o arquivo de outra pessoa; o que não está guardado na conta não volta,
// e a conferência avisa. O backup com arquivos (.zip, spec 138) guarda antes os que faltam, e aí tudo volta. Os arquivos das linhas substituídas ficam
// guardados, para que um backup mais novo ainda os encontre.

type Transaction = Prisma.TransactionClient;
type Tables = Record<DietBackupTableKey, DietBackupRow[]>;

export class DietBackupValidationError extends Error {}

const uuid = z.string().uuid();
const day = z.string().refine(isDateOnly, "data inválida");
/** Instante com o fuso explícito, como o arquivo exportado. */
const instant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/, "data inválida")
  .refine((value) => !Number.isNaN(Date.parse(value)), "data inválida");
const stamps = { createdAt: instant, updatedAt: instant };
/** Decimal como texto ("72.40"), sem perder casas na ida e volta. */
const amount = (min: number, max: number) => z.string().refine((value) => /^\d{1,6}(\.\d{1,3})?$/.test(value) && Number(value) >= min && Number(value) <= max, "número inválido");
const decimal = (min: number, max: number) => amount(min, max).refine((value) => /^\d+(\.\d{1,2})?$/.test(value), "número inválido").nullable();
/** Uma linha obrigatória: só espaços não vale. */
const line = (max: number) => z.string().max(max).refine((value) => cleanLine(value).length >= 1, "texto vazio");
const text = (max: number) => z.string().max(max).nullable();
const position = z.number().int().min(0).max(10_000);

const ROW_SCHEMAS = {
  dietPhases: z.object({ id: uuid, name: line(LIMITS.phaseName), kind: z.enum(PHASE_KINDS), startDate: day, endDate: day.nullable(), notes: text(LIMITS.phaseNotes), ...stamps }).strict(),
  dietPlans: z
    .object({
      id: uuid,
      label: line(LIMITS.label),
      title: text(LIMITS.title),
      kind: z.enum(PLAN_KINDS),
      professional: text(LIMITS.professional),
      receivedOn: day.nullable(),
      startDate: day,
      endDate: day.nullable(),
      dayStructure: text(LIMITS.dayStructure),
      cycle: text(LIMITS.cycle),
      waterLiters: decimal(0, 20),
      notes: text(LIMITS.notes),
      sourceText: text(LIMITS.sourceText),
      coachFeedback: text(LIMITS.checkInText),
      cardio: text(LIMITS.checkInText),
      freeMealRule: text(LIMITS.checkInText),
      nextCheckInOn: day.nullable(),
      fileName: text(120),
      fileBytes: z.number().int().positive().nullable(),
      fileContentType: z.literal("application/pdf").nullable(),
      ...stamps,
    })
    .strict(),
  dietDayTypes: z.object({ id: uuid, planId: uuid, label: line(LIMITS.dayTypeLabel), daysPerCycle: z.number().int().min(1).max(31).nullable(), position }).strict(),
  dietMeals: z.object({ id: uuid, planId: uuid, position, name: line(LIMITS.mealName), optional: z.boolean(), notes: text(LIMITS.mealNotes) }).strict(),
  dietMealItems: z
    .object({
      id: uuid,
      planId: uuid,
      mealId: uuid,
      dayTypeId: uuid.nullable(),
      position,
      food: line(LIMITS.food),
      quantity: decimal(0.01, 100_000),
      unit: z.enum(DIET_UNITS).nullable(),
      alternatives: text(LIMITS.alternatives),
      rawText: text(LIMITS.rawText),
      kcal: decimal(0, 20_000),
      proteinG: decimal(0, 5_000),
      carbsG: decimal(0, 5_000),
      fatG: decimal(0, 5_000),
      referenceSource: z.enum(NUTRITION_SOURCES).nullable(),
      referenceName: text(LIMITS.referenceName),
    })
    .strict(),
  dietFoods: z
    .object({
      id: uuid,
      name: line(LIMITS.foodName),
      source: z.enum(NUTRITION_SOURCES),
      sourceCode: line(LIMITS.foodSourceCode).nullable(),
      sourceName: line(LIMITS.foodSourceName),
      kcal: amount(0, 900),
      proteinG: amount(0, 100),
      carbsG: amount(0, 100),
      fatG: amount(0, 100),
      gramsPerUnit: amount(0.001, 10_000).nullable(),
      gramsPerMl: amount(0.001, 20).nullable(),
      notes: text(LIMITS.foodNotes),
      ...stamps,
    })
    .strict()
    .refine((row) => row.sourceCode !== null || !["TACO", "TBCA", "USDA", "OPEN_FOOD_FACTS"].includes(row.source), { path: ["sourceCode"] })
    .refine((row) => Number(row.proteinG) + Number(row.carbsG) + Number(row.fatG) <= 102, { path: ["proteinG"] }),
  dietItemFoods: z.object({ id: uuid, itemId: uuid, foodId: uuid, position, grams: amount(0.01, 100_000) }).strict(),
  dietAdjustments: z.object({ id: uuid, planId: uuid, date: day, kind: line(LIMITS.adjustmentKind), description: line(LIMITS.adjustmentDescription), ...stamps }).strict(),
  dietCheckIns: z
    .object({
      id: uuid,
      date: day,
      weightKg: decimal(20, 400),
      weightApprox: z.boolean(),
      adherenceDiet: decimal(0, 10),
      adherenceTraining: decimal(0, 10),
      adherenceNote: text(LIMITS.checkInText),
      freeMeals: text(LIMITS.checkInText),
      hunger: z.record(z.string().min(1).max(40), z.number().int().min(0).max(10)).nullable(),
      digestion: text(LIMITS.checkInText),
      sleep: text(LIMITS.checkInText),
      gut: text(LIMITS.checkInText),
      training: text(LIMITS.checkInText),
      extra: text(LIMITS.checkInText),
      report: text(LIMITS.report),
      ...stamps,
    })
    .strict(),
  dietPhotos: z
    .object({
      id: uuid,
      checkInId: uuid.nullable(),
      takenOn: day,
      pose: z.enum(POSES),
      fasted: z.boolean().nullable(),
      contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic"]),
      bytes: z.number().int().positive(),
      width: z.number().int().positive().nullable(),
      height: z.number().int().positive().nullable(),
      notes: text(LIMITS.photoNotes),
      ...stamps,
    })
    .strict(),
  dietEvents: z.object({ id: uuid, date: day, endDate: day.nullable(), category: z.enum(EVENT_CATEGORIES), description: line(LIMITS.eventDescription), ...stamps }).strict(),
} satisfies Record<DietBackupTableKey, z.ZodType>;

const MODELS: Record<DietBackupTableKey, { model: string; table: string }> = {
  dietPhases: { model: "dietPhase", table: "diet_phases" },
  dietPlans: { model: "dietPlan", table: "diet_plans" },
  dietDayTypes: { model: "dietDayType", table: "diet_day_types" },
  dietMeals: { model: "dietMeal", table: "diet_meals" },
  dietMealItems: { model: "dietMealItem", table: "diet_meal_items" },
  dietFoods: { model: "dietFood", table: "diet_foods" },
  dietItemFoods: { model: "dietItemFood", table: "diet_item_foods" },
  dietAdjustments: { model: "dietAdjustment", table: "diet_adjustments" },
  dietCheckIns: { model: "dietCheckIn", table: "diet_check_ins" },
  dietPhotos: { model: "dietPhoto", table: "diet_photos" },
  dietEvents: { model: "dietEvent", table: "diet_events" },
};

const REFERENCES: Record<DietBackupTableKey, Record<string, DietBackupTableKey>> = {
  dietPhases: {},
  dietPlans: {},
  dietDayTypes: { planId: "dietPlans" },
  dietMeals: { planId: "dietPlans" },
  dietMealItems: { planId: "dietPlans", mealId: "dietMeals", dayTypeId: "dietDayTypes" },
  dietFoods: {},
  dietItemFoods: { itemId: "dietMealItems", foodId: "dietFoods" },
  dietAdjustments: { planId: "dietPlans" },
  dietCheckIns: {},
  dietPhotos: { checkInId: "dietCheckIns" },
  dietEvents: {},
};

/** Colunas `date` do banco: no arquivo, só o dia. */
const DAY_FIELDS = new Set(["startDate", "endDate", "receivedOn", "nextCheckInOn", "date", "takenOn"]);
/** Nunca vão no arquivo: o dono, o rótulo e o nome normalizados (refeitos) e o caminho no armazenamento. */
const OMITTED = new Set(["userId", "normalizedLabel", "normalizedName", "fileKey"]);

type Delegate = {
  findMany(args: { orderBy: { id: "asc" } }): Promise<DietBackupRow[]>;
  createMany(args: { data: DietBackupRow[] }): Promise<{ count: number }>;
  deleteMany(): Promise<{ count: number }>;
  count(): Promise<number>;
};

const delegate = (client: Transaction, key: DietBackupTableKey) => (client as unknown as Record<string, Delegate>)[MODELS[key].model];

function serialize(row: DietBackupRow) {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([field]) => !OMITTED.has(field))
      .map(([field, value]) => [
        field,
        value instanceof Date
          ? DAY_FIELDS.has(field)
            ? dateToDateOnly(value)
            : value.toISOString()
          : Prisma.Decimal.isDecimal(value)
            ? (value as Prisma.Decimal).toFixed(Math.max(2, (value as Prisma.Decimal).decimalPlaces()))
            : value,
      ]),
  );
}

/** Tudo da Dieta do usuário da sessão, numa leitura consistente; com `groups`, só o destes grupos (spec 145). */
export async function exportDietBackup(now = new Date(), groups?: readonly string[]): Promise<DietBackupFile> {
  const { prisma } = await getDietContext();
  const partial = groups ? partialGroups(DIET_BACKUP_GROUPS, groups) : [];
  const wanted = tablesOfGroups(DIET_BACKUP_GROUPS, partial.length > 0 ? partial : DIET_BACKUP_GROUPS.map(({ key }) => key));
  const tables = await (prisma as PrismaClient).$transaction(
    async (transaction) => {
      const result = {} as Tables;

      for (const { key } of DIET_BACKUP_TABLES.filter((table) => wanted.has(table.key))) {
        result[key] = (await delegate(transaction, key).findMany({ orderBy: { id: "asc" } })).map(serialize);
      }

      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 60_000 },
  );

  return partial.length > 0
    ? { format: DIET_BACKUP_FORMAT, version: DIET_BACKUP_PARTIAL_VERSION, exportedAt: now.toISOString(), groups: partial, tables }
    : { format: DIET_BACKUP_FORMAT, version: DIET_BACKUP_VERSION, exportedAt: now.toISOString(), tables };
}

/**
 * Confere o arquivo inteiro, sem gravar. O parcial traz só as tabelas dos grupos que declara; as outras voltam vazias.
 * `requested`: os grupos a restaurar, entre os do arquivo; sem ele, todos os que o arquivo traz (spec 145).
 */
export function parseDietBackup(input: unknown, requested?: unknown): { file: DietBackupFile; chosen: readonly string[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new DietBackupValidationError("O arquivo não é um backup da Dieta.");
  }

  const candidate = input as Record<string, unknown>;
  const format = currentFormatName(candidate.format);

  if (format !== DIET_BACKUP_FORMAT) {
    throw new DietBackupValidationError(
      typeof format === "string" && format.startsWith(`${BACKUP_FORMAT_PREFIX}-`)
        ? "Este é o backup de outra área: restaure-o na Configuração, pela área dele."
        : "O arquivo não é um backup da Dieta.",
    );
  }

  const partial = candidate.version === DIET_BACKUP_PARTIAL_VERSION;

  if (candidate.version !== 1 && candidate.version !== DIET_BACKUP_VERSION && !partial) {
    throw new DietBackupValidationError(
      typeof candidate.version === "number" && candidate.version > DIET_BACKUP_PARTIAL_VERSION
        ? "O backup é de uma versão mais nova do aplicativo."
        : "O backup não informa uma versão conhecida do formato.",
    );
  }

  if (typeof candidate.exportedAt !== "string" || Number.isNaN(Date.parse(candidate.exportedAt))) {
    throw new DietBackupValidationError("O backup não informa quando foi exportado.");
  }

  const choice = chooseGroups(DIET_BACKUP_GROUPS, { declared: candidate.groups, partial, requested });

  if (!choice.ok) {
    throw new DietBackupValidationError(choice.message);
  }

  const source = candidate.tables;

  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new DietBackupValidationError("O backup não tem as tabelas de dados.");
  }

  const known = new Set<string>(DIET_BACKUP_TABLES.map((table) => table.key));
  const unknownTable = Object.keys(source).find((key) => !known.has(key));

  if (unknownTable) {
    throw new DietBackupValidationError(`O backup tem dados que esta área não conhece (${unknownTable}).`);
  }

  const undeclared = partial ? undeclaredTable(DIET_BACKUP_GROUPS, choice.inFile, source) : undefined;

  if (undeclared) {
    throw new DietBackupValidationError(`O backup traz a tabela ${undeclared}, que não é das partes que ele declara.`);
  }

  const inFile = tablesOfGroups(DIET_BACKUP_GROUPS, choice.inFile);
  const tables = {} as Tables;

  for (const { key } of DIET_BACKUP_TABLES) {
    // As dos grupos do arquivo são obrigatórias: sem uma delas, restaurar apagaria os dados dela.
    const sent = (source as Record<string, unknown>)[key];
    const optional = !inFile.has(key) || (candidate.version === 1 && DIET_BACKUP_SINCE_V2.includes(key));
    const list = optional && sent === undefined ? [] : sent;

    if (!Array.isArray(list)) {
      throw new DietBackupValidationError(`O backup não traz a tabela ${key}.`);
    }

    tables[key] = list.map((row, index) => {
      const parsed = ROW_SCHEMAS[key].safeParse(row);

      if (!parsed.success) {
        throw new DietBackupValidationError(`A linha ${index + 1} de ${key} tem ${parsed.error.issues[0]?.path.join(".") || "registro"} inválido.`);
      }

      return parsed.data as DietBackupRow;
    });
  }

  checkConsistency(tables);
  const version = partial ? DIET_BACKUP_PARTIAL_VERSION : DIET_BACKUP_VERSION;
  return { file: { format: DIET_BACKUP_FORMAT, version, exportedAt: candidate.exportedAt, tables }, chosen: choice.chosen };
}

const hasRepeated = (values: unknown[]) => new Set(values).size !== values.length;

/** O que o banco ou as telas recusariam: ids e rótulos repetidos, referência quebrada ou cruzada, datas trocadas. */
function checkConsistency(tables: Tables) {
  const fail = (message: string): never => {
    throw new DietBackupValidationError(message);
  };

  for (const { key } of DIET_BACKUP_TABLES) {
    if (hasRepeated(tables[key].map((row) => row.id))) fail(`O backup repete ids em ${key}.`);

    for (const [field, target] of Object.entries(REFERENCES[key])) {
      const targets = new Set(tables[target].map((row) => row.id));
      if (tables[key].some((row) => row[field] !== null && !targets.has(row[field]))) fail(`O backup tem ${key} apontando para ${target} que não existe.`);
    }

    if (tables[key].some((row) => typeof row.endDate === "string" && row.endDate < ((row.startDate ?? row.date) as string))) fail(`O backup tem ${key} com o fim antes do início.`);
  }

  if (hasRepeated(tables.dietPlans.map((row) => normalizeLabel(row.label as string)))) fail("O backup tem duas dietas com o mesmo rótulo.");

  for (const key of ["dietDayTypes", "dietMeals"] as const) {
    if (hasRepeated(tables[key].map((row) => `${row.planId}/${row.position}`))) fail(`O backup repete posições em ${key}.`);
  }

  if (hasRepeated(tables.dietFoods.map((row) => normalizeLabel(row.name as string)))) fail("O backup tem dois alimentos com o mesmo nome.");
  if (hasRepeated(tables.dietFoods.filter((row) => row.sourceCode !== null).map((row) => `${row.source}/${row.sourceCode}`))) fail("O backup tem o mesmo registro da fonte em dois alimentos.");
  if (hasRepeated(tables.dietItemFoods.map((row) => `${row.itemId}/${row.position}`))) fail("O backup repete posições em dietItemFoods.");

  const planOf = new Map([...tables.dietDayTypes, ...tables.dietMeals].map((row) => [row.id, row.planId]));
  if (tables.dietMealItems.some((row) => planOf.get(row.mealId) !== row.planId || (row.dayTypeId !== null && planOf.get(row.dayTypeId) !== row.planId))) {
    fail("O backup tem um alimento numa refeição ou tipo de dia de outra dieta.");
  }

  const phases = tables.dietPhases as { id: string; startDate: string; endDate: string | null }[];
  if (phases.some((phase) => overlappingPhase(phases, phase))) fail("O backup tem fases com datas sobrepostas.");
}

type StoredFiles = { photos: Map<string, string>; plans: Map<string, string>; missingPhotos: number; missingPlans: number };
type DietFileRef = { kind: "photo" | "plan"; id: string; contentType: string };

const canonicalKey = (userId: string, { kind, id, contentType }: DietFileRef) => (kind === "photo" ? photoKey(userId, id, contentType as PhotoType) : planFileKey(userId, id));

/**
 * Onde cada arquivo está nesta conta: no caminho que a linha de hoje usa (numa conta que recebeu ids novos ele não é o do
 * id) ou no caminho padrão do id, refeito com o usuário da sessão.
 */
async function locateFiles(prisma: PrismaClient, userId: string, refs: readonly DietFileRef[]) {
  const [photos, plans] = await Promise.all([prisma.dietPhoto.findMany({ select: { id: true, fileKey: true } }), prisma.dietPlan.findMany({ where: { fileKey: { not: null } }, select: { id: true, fileKey: true } })]);
  const current = { photo: new Map(photos.map((row) => [row.id, row.fileKey])), plan: new Map(plans.map((row) => [row.id, row.fileKey])) };
  const storage = getFileStorage();
  return inBatches(refs, async (ref) => ({ ref, found: await firstStored(storage, [current[ref.kind].get(ref.id), canonicalKey(userId, ref)]) }));
}

/** Quais fotos e PDFs do arquivo estão guardados nesta conta. */
async function findStoredFiles(prisma: PrismaClient, tables: Tables, userId: string): Promise<StoredFiles> {
  const located = await locateFiles(prisma, userId, [
    ...tables.dietPhotos.map((row) => ({ kind: "photo" as const, id: row.id as string, contentType: row.contentType as string })),
    ...tables.dietPlans.filter((row) => row.fileName !== null).map((row) => ({ kind: "plan" as const, id: row.id as string, contentType: "application/pdf" })),
  ]);
  const of = (kind: DietFileRef["kind"]) => new Map(located.flatMap(({ ref, found }) => (ref.kind === kind && found ? [[ref.id, found.key] as const] : [])));
  const missing = (kind: DietFileRef["kind"]) => located.filter(({ ref, found }) => ref.kind === kind && !found).length;

  return { photos: of("photo"), plans: of("plan"), missingPhotos: missing("photo"), missingPlans: missing("plan") };
}

const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic"]);

/** Importação com arquivos (spec 138): os ids dos que faltam guardar nesta conta, ou que estão com outro tamanho. */
export async function missingDietFiles(files: readonly { kind: string; id: string; contentType: string; bytes: number }[]): Promise<string[]> {
  const { prisma, userId } = await getDietContext();
  const refs = files.filter((file): file is DietFileRef & { bytes: number } => file.kind === "plan" || (file.kind === "photo" && PHOTO_TYPES.has(file.contentType)));
  const expected = new Map(refs.map((ref) => [ref.id, ref.bytes]));
  return (await locateFiles(prisma, userId, refs)).filter(({ ref, found }) => found?.bytes !== expected.get(ref.id)).map(({ ref }) => ref.id);
}

/** Guarda uma foto ou um PDF do backup no caminho padrão do id, na pasta do usuário da sessão; as linhas vêm na restauração. */
export async function storeDietBackupFile(kind: string, id: string, bytes: Uint8Array): Promise<void> {
  const { userId } = await getDietContext();
  const storage = getFileStorage();
  const image = kind === "photo" && bytes.length <= MAX_PHOTO_BYTES ? detectImage(bytes) : null;
  const contentType = image?.contentType ?? (kind === "plan" && bytes.length <= MAX_PDF_BYTES && isPdf(bytes) ? "application/pdf" : null);

  if (!storage) throw new DietEditError("O armazenamento de arquivos não está configurado neste servidor.");
  if (!contentType) throw new DietEditError("O backup tem uma foto ou um PDF que não pode ser guardado.");

  await storage.put(canonicalKey(userId, { kind: kind as DietFileRef["kind"], id, contentType }), bytes, contentType);
}

function missingFilesWarnings({ missingPhotos, missingPlans }: StoredFiles) {
  const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);
  return [
    ...(missingPhotos > 0 ? [{ group: "checkIns", message: `${plural(missingPhotos, "foto não está guardada", "fotos não estão guardadas")} nesta conta e não ${missingPhotos === 1 ? "volta" : "voltam"} pelo backup: envie de novo.` }] : []),
    ...(missingPlans > 0 ? [{ group: "plans", message: `${plural(missingPlans, "dieta volta", "dietas voltam")} sem o PDF, que não está guardado nesta conta.` }] : []),
  ];
}

/** Linhas no formato do Prisma: datas, rótulo normalizado e o caminho dos arquivos encontrados. */
function prepareRows(tables: Tables, files: StoredFiles): Tables {
  const convert = (row: DietBackupRow) =>
    Object.fromEntries(
      Object.entries(row).map(([field, value]) => [
        field,
        typeof value !== "string" ? value : DAY_FIELDS.has(field) ? dateOnlyToDate(value) : field === "createdAt" || field === "updatedAt" ? new Date(value) : value,
      ]),
    );
  const result = Object.fromEntries(DIET_BACKUP_TABLES.map(({ key }) => [key, tables[key].map(convert)])) as Tables;

  result.dietPlans = result.dietPlans.map((row) => {
    const fileKey = files.plans.get(row.id as string) ?? null;
    return { ...row, normalizedLabel: normalizeLabel(row.label as string), fileKey, ...(fileKey ? {} : { fileName: null, fileBytes: null, fileContentType: null }) };
  });
  result.dietFoods = result.dietFoods.map((row) => ({ ...row, normalizedName: normalizeLabel(row.name as string) }));
  result.dietPhotos = result.dietPhotos.filter((row) => files.photos.has(row.id as string)).map((row) => ({ ...row, fileKey: files.photos.get(row.id as string) }));
  result.dietCheckIns = result.dietCheckIns.map((row) => ({ ...row, hunger: row.hunger ?? Prisma.DbNull }));
  return result;
}

const countsOf = (tables: Record<DietBackupTableKey, unknown[]>) => Object.fromEntries(DIET_BACKUP_TABLES.map(({ key }) => [key, tables[key].length])) as DietBackupCounts;

async function currentCounts(client: Transaction): Promise<DietBackupCounts> {
  const counts = {} as DietBackupCounts;
  for (const { key } of DIET_BACKUP_TABLES) {
    counts[key] = await delegate(client, key).count();
  }
  return counts;
}

/** Resumo do arquivo ao lado dos dados atuais, sem gravar nada. */
export async function previewDietBackup(input: unknown): Promise<DietBackupPreview> {
  const { prisma, userId } = await getDietContext();
  const { file } = parseDietBackup(input);
  const days = file.tables.dietCheckIns.map((row) => row.date as string).sort();

  return {
    exportedAt: file.exportedAt,
    version: file.version,
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    file: countsOf(file.tables),
    current: await currentCounts(prisma as unknown as Transaction),
    warnings: [],
    fileWarnings: missingFilesWarnings(await findStoredFiles(prisma, file.tables, userId)),
  };
}

/**
 * Ids do arquivo que outro usuário já usa ganham ids novos, e as referências acompanham. Roda depois de apagar os dados
 * do usuário; a consulta crua vê todas as linhas, de propósito.
 */
async function replaceTakenIds(transaction: Transaction, rows: Tables): Promise<Tables> {
  const replaced = new Map<DietBackupTableKey, Map<string, string>>();
  const result = {} as Tables;

  for (const { key } of DIET_BACKUP_TABLES) {
    const ids = rows[key].map((row) => row.id as string);
    const taken = ids.length
      ? await transaction.$queryRawUnsafe<{ id: string }[]>(`SELECT "id"::text AS "id" FROM "${MODELS[key].table}" WHERE "id" = ANY($1::uuid[])`, ids)
      : [];
    const own = new Map(taken.map(({ id }) => [id, randomUUID() as string]));
    replaced.set(key, own);

    result[key] = rows[key].map((row) => {
      const next: DietBackupRow = { ...row, id: own.get(row.id as string) ?? row.id };
      for (const [field, target] of Object.entries(REFERENCES[key])) {
        next[field] = replaced.get(target)!.get(row[field] as string) ?? row[field];
      }
      return next;
    });
  }

  return result;
}

/**
 * Substitui a Dieta do usuário pela do arquivo, numa transação. Repetir a mesma restauração dá o mesmo resultado. As
 * demais áreas, as áreas ligadas e os arquivos guardados não são tocados. Com `groups`, troca só as tabelas destes grupos e
 * deixa as outras como estão (spec 145).
 */
export async function restoreDietBackup(input: unknown, options: { importId?: string; groups?: unknown } = {}): Promise<DietBackupCounts> {
  const { prisma, userId } = await getDietContext();
  const { file, chosen } = parseDietBackup(input, options.groups);
  const replaced = tablesOfGroups(DIET_BACKUP_GROUPS, chosen);
  const tables = DIET_BACKUP_TABLES.filter(({ key }) => replaced.has(key));
  const restored = Object.fromEntries(DIET_BACKUP_TABLES.map(({ key }) => [key, replaced.has(key) ? file.tables[key] : []])) as Tables;
  const rows = prepareRows(restored, await findStoredFiles(prisma, restored, userId));

  return (prisma as PrismaClient).$transaction(
    async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${DIET_RESTORE_LOCK_KEY})`;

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
        throw new Error(`A restauração gravou ${counts[mismatch.key]} linhas em ${mismatch.key}, e o backup tem ${expected[mismatch.key]}.`);
      }

      await transaction.backupImportLog.create({
        data: { userId: SCOPED_USER, groupId: options.importId ?? randomUUID(), area: "diet", groups: partialGroups(DIET_BACKUP_GROUPS, chosen), exportedAt: new Date(file.exportedAt), formatVersion: file.version },
      });

      return counts;
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}
