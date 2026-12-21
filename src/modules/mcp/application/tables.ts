import * as enums from "@/generated/prisma/enums";
import type { PrismaClient } from "@/generated/prisma/client";
import { AREA_MODULES, EXCLUDED_MODELS, EXPOSED_TABLES, type AreaId, type TableDefinition } from "@/modules/mcp/domain/catalog";
import type { ColumnInfo, ColumnType } from "@/modules/mcp/domain/query";

// Registro das tabelas do MCP (spec 109): o catálogo (quais e por quê) cruzado com os
// metadados do Prisma (colunas e tipos). Os metadados vêm de `_runtimeDataModel`,
// interno do Prisma; um teste confere o formato a cada atualização da biblioteca.

type RuntimeField = { name: string; kind: string; type: string };
export type RuntimeModel = { dbName?: string | null; fields: RuntimeField[] };
export type RuntimeModels = Record<string, RuntimeModel>;

export type ExposedTable = TableDefinition & {
  /** Nome da tabela no banco, como o Claude a chama. */
  name: string;
  columns: ColumnInfo[];
  columnMap: Map<string, ColumnInfo>;
};

const SCALAR_TYPES: Record<string, ColumnType> = {
  String: "texto",
  Int: "inteiro",
  BigInt: "bigint",
  Decimal: "decimal",
  DateTime: "data_hora",
  Boolean: "booleano",
  Json: "json",
};

export function readRuntimeModels(prisma: PrismaClient): RuntimeModels {
  const models = (prisma as unknown as { _runtimeDataModel?: { models?: RuntimeModels } })._runtimeDataModel?.models;

  if (!models || typeof models !== "object" || Object.keys(models).length === 0) {
    throw new Error("Metadados do Prisma indisponíveis para o MCP.");
  }

  return models;
}

function lowerFirst(value: string) {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

/** Nome do delegate do Prisma (`prisma.positionAllocation`) para o modelo. */
export function delegateName(model: string) {
  return lowerFirst(model);
}

function columnOf(field: RuntimeField, optional: ReadonlySet<string> | undefined): ColumnInfo | null {
  const nullable = optional?.has(field.name) ?? false;

  if (field.kind === "scalar") {
    const type = SCALAR_TYPES[field.type];
    return type ? { name: field.name, type, nullable } : null;
  }

  if (field.kind === "enum") {
    const values = (enums as unknown as Record<string, Record<string, string> | undefined>)[field.type];
    return { name: field.name, type: "enum", enumValues: values ? Object.values(values) : [], nullable };
  }

  return null;
}

/**
 * Colunas opcionais (que aceitam nulo) de cada modelo (spec 117). Os metadados de execução do Prisma não
 * dizem isso; o cliente embute o texto do esquema (`_engineConfig.inlineSchema`, interno como
 * `_runtimeDataModel`), e a opcional é a que termina o tipo em `?`. Um teste confere o formato a cada
 * atualização da biblioteca; sem o texto, nenhuma coluna vale como opcional.
 */
export function readNullableFields(prisma: PrismaClient): Map<string, Set<string>> {
  const schema = (prisma as unknown as { _engineConfig?: { inlineSchema?: unknown } })._engineConfig?.inlineSchema;
  const result = new Map<string, Set<string>>();

  if (typeof schema !== "string") {
    return result;
  }

  let current: Set<string> | null = null;

  for (const line of schema.split("\n")) {
    const header = /^model (\w+) \{/.exec(line);

    if (header) {
      current = new Set();
      result.set(header[1], current);
    } else if (line.startsWith("}")) {
      current = null;
    } else if (current) {
      const optional = /^\s+(\w+)\s+\w+(\[\])?\?(\s|$)/.exec(line);

      if (optional) {
        current.add(optional[1]);
      }
    }
  }

  return result;
}

export function buildTableRegistry(models: RuntimeModels, nullable: ReadonlyMap<string, ReadonlySet<string>> = new Map()): ExposedTable[] {
  return EXPOSED_TABLES.map((definition) => {
    const model = models[definition.model];

    if (!model) {
      throw new Error(`O catálogo do MCP cita o modelo ${definition.model}, que não existe no Prisma.`);
    }

    const hidden = new Set(definition.hide ?? []);
    // `userId` é sempre o do dono e repetido em toda linha: só ocupa espaço.
    const columns = model.fields
      .map((field) => columnOf(field, nullable.get(definition.model)))
      .filter((column): column is ColumnInfo => column !== null && !hidden.has(column.name) && column.name !== "userId");

    return {
      ...definition,
      name: model.dbName ?? delegateName(definition.model),
      columns,
      columnMap: new Map(columns.map((column) => [column.name, column])),
    };
  });
}

/** Modelos do Prisma que o catálogo não decidiu (nem expõe, nem exclui). */
export function undecidedModels(models: RuntimeModels) {
  const decided = new Set([...EXPOSED_TABLES.map((table) => table.model), ...Object.keys(EXCLUDED_MODELS)]);
  return Object.keys(models).filter((model) => !decided.has(model));
}

/** As tabelas das áreas que o usuário pode usar (concessões lidas no momento da chamada). */
export function tablesForModules(registry: readonly ExposedTable[], modules: readonly string[]) {
  return registry.filter((table) => {
    const required = AREA_MODULES[table.area];
    return required === null || modules.includes(required);
  });
}

export function areasForModules(modules: readonly string[]): AreaId[] {
  return (Object.keys(AREA_MODULES) as AreaId[]).filter((area) => {
    const required = AREA_MODULES[area];
    return required === null || modules.includes(required);
  });
}
