// Monta consultas somente leitura a partir do pedido do Claude (spec 109): confere
// colunas, operadores e tipos contra o modelo e devolve os argumentos do Prisma.
// Nada aqui chama o banco; só `findMany`, `count`, `aggregate` e `groupBy` são
// montados, e as colunas vêm sempre da própria tabela (sem relações).

export type ColumnType = "texto" | "inteiro" | "bigint" | "decimal" | "data_hora" | "booleano" | "json" | "enum";

export type ColumnInfo = {
  name: string;
  type: ColumnType;
  enumValues?: readonly string[];
  /** Coluna que aceita nulo (opcional no modelo do Prisma). Ausente vale "obrigatória". */
  nullable?: boolean;
};

export const FILTER_OPERATORS = [
  "igual",
  "diferente",
  "maior",
  "maior_igual",
  "menor",
  "menor_igual",
  "em",
  "contem",
  "nulo",
  "nao_nulo",
] as const;
export type FilterOperator = (typeof FILTER_OPERATORS)[number];

export type Filter = { coluna: string; operador: FilterOperator; valor?: unknown };
export type OrderBy = { coluna: string; direcao?: "asc" | "desc" };

export const MAX_ROWS = 200;
export const DEFAULT_ROWS = 50;
export const MAX_OFFSET = 100_000;
export const MAX_IN_VALUES = 100;
export const MAX_GROUP_ROWS = 500;

/** Erro de pedido (coluna que não existe, valor do tipo errado): vai de volta ao Claude como texto. */
export class QueryError extends Error {}

const SORTABLE: ReadonlySet<ColumnType> = new Set(["texto", "inteiro", "bigint", "decimal", "data_hora", "booleano", "enum"]);
const COMPARABLE: ReadonlySet<ColumnType> = new Set(["inteiro", "bigint", "decimal", "data_hora"]);
const NUMERIC: ReadonlySet<ColumnType> = new Set(["inteiro", "bigint", "decimal"]);
const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;
const INTEGER_TEXT = /^-?\d+$/;

function column(columns: ReadonlyMap<string, ColumnInfo>, name: string): ColumnInfo {
  const found = columns.get(name);

  if (!found) {
    const known = [...columns.keys()].join(", ");
    throw new QueryError(`A coluna "${name}" não existe nesta tabela. Colunas: ${known}.`);
  }

  return found;
}

/** Converte o valor do JSON do pedido para o que o Prisma aceita naquela coluna. */
export function coerceValue(info: ColumnInfo, value: unknown): unknown {
  const fail = (): never => {
    throw new QueryError(`Valor inválido para a coluna "${info.name}" (${info.type}): ${JSON.stringify(value)}.`);
  };

  switch (info.type) {
    case "texto":
      return typeof value === "string" ? value : fail();
    case "inteiro": {
      const number = typeof value === "string" && INTEGER_TEXT.test(value) ? Number(value) : value;
      return typeof number === "number" && Number.isSafeInteger(number) ? number : fail();
    }
    case "bigint": {
      if ((typeof value === "number" && Number.isSafeInteger(value)) || (typeof value === "string" && INTEGER_TEXT.test(value))) {
        return BigInt(value);
      }
      return fail();
    }
    case "decimal": {
      const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
      return typeof text === "string" && DECIMAL_TEXT.test(text) ? text : fail();
    }
    case "data_hora": {
      if (typeof value !== "string") return fail();
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? fail() : date;
    }
    case "booleano": {
      if (typeof value === "boolean") return value;
      if (value === "true") return true;
      if (value === "false") return false;
      return fail();
    }
    case "enum":
      return typeof value === "string" && info.enumValues?.includes(value) ? value : fail();
    case "json":
      return fail();
  }
}

function conditionFor(info: ColumnInfo, filter: Filter) {
  const { operador, valor } = filter;

  if (info.type === "json") {
    throw new QueryError(`A coluna "${info.name}" é JSON e não aceita filtro.`);
  }

  if (operador === "nulo") return { equals: null };
  if (operador === "nao_nulo") return { not: null };

  if (valor === undefined || valor === null) {
    throw new QueryError(`O operador "${operador}" pede um valor (coluna "${info.name}").`);
  }

  switch (operador) {
    case "igual":
      return { equals: coerceValue(info, valor) };
    case "diferente":
      return { not: coerceValue(info, valor) };
    case "em": {
      if (!Array.isArray(valor) || valor.length === 0 || valor.length > MAX_IN_VALUES) {
        throw new QueryError(`"em" pede uma lista de 1 a ${MAX_IN_VALUES} valores (coluna "${info.name}").`);
      }
      return { in: valor.map((item) => coerceValue(info, item)) };
    }
    case "contem": {
      if (info.type !== "texto" || typeof valor !== "string") {
        throw new QueryError(`"contem" só serve para colunas de texto (coluna "${info.name}").`);
      }
      return { contains: valor, mode: "insensitive" };
    }
    default: {
      if (!COMPARABLE.has(info.type)) {
        throw new QueryError(`"${operador}" só serve para números e datas (coluna "${info.name}", ${info.type}).`);
      }
      const key = { maior: "gt", maior_igual: "gte", menor: "lt", menor_igual: "lte" }[operador];
      return { [key]: coerceValue(info, valor) };
    }
  }
}

/**
 * Os filtros se combinam com "e". Em SQL, `coluna <> valor` descarta as linhas em que a coluna é nula; o
 * "diferente" do MCP não: numa coluna anulável ele inclui as linhas sem valor (spec 117).
 */
export function buildWhere(columns: ReadonlyMap<string, ColumnInfo>, filters: readonly Filter[] | undefined) {
  const clauses = (filters ?? []).map((filter) => {
    const info = column(columns, filter.coluna);
    const condition = conditionFor(info, filter);

    return filter.operador === "diferente" && info.nullable
      ? { OR: [{ [filter.coluna]: condition }, { [filter.coluna]: { equals: null } }] }
      : { [filter.coluna]: condition };
  });
  return clauses.length === 0 ? {} : { AND: clauses };
}

export function buildSelect(columns: ReadonlyMap<string, ColumnInfo>, requested: readonly string[] | undefined) {
  const names = requested && requested.length > 0 ? requested : [...columns.keys()];
  return Object.fromEntries(names.map((name) => [column(columns, name).name, true]));
}

/** A ordem pedida e, por último, o `id` (quando existe): a paginação não repete nem pula linha. */
export function buildOrderBy(columns: ReadonlyMap<string, ColumnInfo>, order: readonly OrderBy[] | undefined) {
  const orderBy = (order ?? []).map((item) => {
    const info = column(columns, item.coluna);

    if (!SORTABLE.has(info.type)) {
      throw new QueryError(`A coluna "${info.name}" (${info.type}) não pode ordenar.`);
    }

    return { [info.name]: item.direcao ?? "asc" };
  });

  if (columns.has("id") && !(order ?? []).some((item) => item.coluna === "id")) {
    orderBy.push({ id: "asc" });
  }

  return orderBy;
}

export type AggregateFunction = "contagem" | "soma" | "media" | "minimo" | "maximo";
export type Metric = { funcao: AggregateFunction; coluna?: string };

const PRISMA_AGGREGATE: Record<Exclude<AggregateFunction, "contagem">, "_sum" | "_avg" | "_min" | "_max"> = {
  soma: "_sum",
  media: "_avg",
  minimo: "_min",
  maximo: "_max",
};

export type AggregatePlan = {
  /** Argumentos do Prisma para as funções (`_count`, `_sum`, ...), sem `by`/`where`. */
  args: Record<string, Record<string, true>>;
  /** Como ler cada métrica do resultado do Prisma e como ela se chama na resposta. */
  outputs: { name: string; funcao: AggregateFunction; column: string | null }[];
};

export function buildAggregate(columns: ReadonlyMap<string, ColumnInfo>, metrics: readonly Metric[]): AggregatePlan {
  const args: Record<string, Record<string, true>> = {};
  const outputs: AggregatePlan["outputs"] = [];

  for (const metric of metrics) {
    if (metric.funcao === "contagem") {
      args._count = { ...args._count, _all: true };
      outputs.push({ name: "contagem", funcao: "contagem", column: null });
      continue;
    }

    if (!metric.coluna) {
      throw new QueryError(`A métrica "${metric.funcao}" pede uma coluna.`);
    }

    const info = column(columns, metric.coluna);
    const needsNumber = metric.funcao === "soma" || metric.funcao === "media";

    if (needsNumber ? !NUMERIC.has(info.type) : !SORTABLE.has(info.type)) {
      throw new QueryError(`"${metric.funcao}" não serve para a coluna "${info.name}" (${info.type}).`);
    }

    const key = PRISMA_AGGREGATE[metric.funcao];
    args[key] = { ...args[key], [info.name]: true };
    outputs.push({ name: `${metric.funcao}_${info.name}`, funcao: metric.funcao, column: info.name });
  }

  return { args, outputs };
}

export function buildGroupBy(columns: ReadonlyMap<string, ColumnInfo>, names: readonly string[] | undefined) {
  return (names ?? []).map((name) => {
    const info = column(columns, name);

    if (info.type === "json") {
      throw new QueryError(`A coluna "${info.name}" é JSON e não agrupa.`);
    }

    return info.name;
  });
}
