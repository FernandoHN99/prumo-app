import { z } from "zod";

import type { PrismaClient } from "@/generated/prisma/client";
import { quoteSymbolsOf } from "@/modules/backup/application/backup";
import { AREA_LABELS } from "@/modules/mcp/domain/catalog";
import { getAllocationOverview } from "@/modules/portfolio/application/get-allocation-overview";
import { getMonthContext } from "@/modules/portfolio/application/get-month-context";
import { getOverviewData } from "@/modules/portfolio/application/get-overview-data";
import { runAsUser, scopedPrisma } from "@/lib/user-db";
import { getPrismaClient } from "@/lib/prisma";
import { readUserAccess } from "@/modules/access/application/module-access";
import {
  buildAggregate,
  buildGroupBy,
  buildOrderBy,
  buildSelect,
  buildWhere,
  DEFAULT_ROWS,
  FILTER_OPERATORS,
  MAX_GROUP_ROWS,
  MAX_OFFSET,
  MAX_ROWS,
} from "@/modules/mcp/domain/query";
import { allocationForMcp, overviewForMcp } from "@/modules/mcp/application/investment-views";
import { toPlain } from "@/modules/mcp/application/serialize";
import { ToolInputError, type ToolContext, type ToolDefinition, type ToolOutput } from "@/modules/mcp/application/tool-kit";
import {
  buildTableRegistry,
  delegateName,
  readNullableFields,
  readRuntimeModels,
  tablesForModules,
  type ExposedTable,
} from "@/modules/mcp/application/tables";

// As ferramentas de leitura do MCP (spec 109); as de escrita (spec 111) ficam em `write-tools-*.ts`.
// Todas as daqui leem; nenhuma escreve. As consultas passam
// pelo cliente com escopo do usuário (user-db.ts), então só alcançam linhas dele, e as
// áreas pessoais só existem para quem tem a concessão, conferida a cada chamada.

export { ToolInputError };
export type { ToolDefinition, ToolOutput };

type Delegate = {
  findMany(args: object): Promise<unknown[]>;
  count(args: object): Promise<number>;
  groupBy(args: object): Promise<Record<string, unknown>[]>;
  aggregate(args: object): Promise<Record<string, unknown>>;
};

type Context = ToolContext;

const filterSchema = z.object({
  coluna: z.string().describe("Nome da coluna (de listar_tabelas)."),
  operador: z.enum(FILTER_OPERATORS).describe("igual, diferente, maior, maior_igual, menor, menor_igual, em (lista), contem (texto), nulo, nao_nulo."),
  valor: z.unknown().optional().describe("Valor a comparar. Decimais e datas como texto: '1234.50', '2026-10-01'. Omitir em nulo/nao_nulo."),
});

const orderSchema = z.object({ coluna: z.string(), direcao: z.enum(["asc", "desc"]).optional() });

const tableName = z.string().min(1).describe("Nome da tabela, como em listar_tabelas (ex.: positions).");

const monthSchema = z.object({
  mes: z
    .string()
    .regex(/^\d{4}-\d{2}$/, "Use o formato AAAA-MM.")
    .optional()
    .describe("Competência AAAA-MM (ex.: 2026-10). Sem ela, a mais recente."),
});

function delegateOf(context: Context, table: ExposedTable) {
  return (context.db as unknown as Record<string, Delegate>)[delegateName(table.model)];
}

function findTable(context: Context, name: string) {
  const wanted = name.trim().toLowerCase();
  const table = context.tables.find((entry) => entry.name === wanted || entry.model.toLowerCase() === wanted);

  if (!table) {
    throw new ToolInputError(
      `A tabela "${name}" não existe ou a conta não tem acesso a ela. Tabelas: ${context.tables.map((entry) => entry.name).join(", ")}.`,
    );
  }

  return table;
}

/** Cotações compartilhadas: só os símbolos do usuário (como o backup), nunca as de outros. */
async function baseWhere(context: Context, table: ExposedTable) {
  return table.quoteSymbolScoped ? { symbol: { in: await context.quoteSymbols() } } : {};
}

function columnsView(table: ExposedTable) {
  return table.columns.map((column) =>
    column.type === "enum" ? { nome: column.name, tipo: "enum", valores: column.enumValues } : { nome: column.name, tipo: column.type },
  );
}

async function inChunks<T, R>(items: readonly T[], size: number, work: (item: T) => Promise<R>) {
  const results: R[] = [];

  for (let index = 0; index < items.length; index += size) {
    results.push(...(await Promise.all(items.slice(index, index + size).map(work))));
  }

  return results;
}

const listTables: ToolDefinition = {
  name: "listar_tabelas",
  title: "Listar tabelas",
  description:
    "Mapa dos dados da conta: as áreas disponíveis e, por tabela, a descrição, as colunas (nome e tipo) e o total de linhas. Comece por aqui.",
  schema: z.object({}),
  async run(_args, context) {
    const counts = await inChunks(context.tables, 8, async (table) =>
      delegateOf(context, table).count({ where: await baseWhere(context, table) }),
    );
    const areas = [...new Set(context.tables.map((table) => table.area))];

    return {
      payload: {
        areas: areas.map((area) => ({ id: area, nome: AREA_LABELS[area] })),
        tabelas: context.tables.map((table, index) => ({
          tabela: table.name,
          area: table.area,
          descricao: table.description,
          linhas: counts[index],
          colunas: columnsView(table),
        })),
      },
    };
  },
};

const querySchema = z.object({
  tabela: tableName,
  colunas: z.array(z.string()).max(60).optional().describe("Colunas a devolver; sem isso, todas."),
  filtros: z.array(filterSchema).max(10).optional().describe("Combinados com 'e'."),
  ordem: z.array(orderSchema).max(3).optional(),
  limite: z.number().int().min(1).max(MAX_ROWS).optional().describe(`Linhas por chamada (padrão ${DEFAULT_ROWS}, máximo ${MAX_ROWS}).`),
  deslocamento: z.number().int().min(0).max(MAX_OFFSET).optional().describe("Linhas a pular, para paginar."),
});

const queryTable: ToolDefinition = {
  name: "consultar_tabela",
  title: "Consultar tabela",
  description:
    "Lê linhas de uma tabela da conta, com filtros, ordem e paginação. Somente leitura. Dinheiro e datas voltam como texto (decimais exatos, ISO 8601).",
  schema: querySchema,
  async run(args: z.infer<typeof querySchema>, context) {
    const table = findTable(context, args.tabela);
    const delegate = delegateOf(context, table);
    const limit = args.limite ?? DEFAULT_ROWS;
    const offset = args.deslocamento ?? 0;
    const filters = buildWhere(table.columnMap, args.filtros);
    const base = await baseWhere(context, table);
    const where = { ...base, ...filters };
    const [rows, total] = await Promise.all([
      delegate.findMany({
        where,
        select: buildSelect(table.columnMap, args.colunas),
        orderBy: buildOrderBy(table.columnMap, args.ordem),
        take: limit,
        skip: offset,
      }),
      delegate.count({ where }),
    ]);

    return {
      table: table.name,
      rows: rows.length,
      payload: {
        tabela: table.name,
        total,
        deslocamento: offset,
        quantidade: rows.length,
        proximo_deslocamento: offset + rows.length < total ? offset + rows.length : null,
        linhas: toPlain(rows),
      },
    };
  },
};

const metricSchema = z.object({
  funcao: z.enum(["contagem", "soma", "media", "minimo", "maximo"]),
  coluna: z.string().optional().describe("Obrigatória, exceto em contagem."),
});

const aggregateSchema = z.object({
  tabela: tableName,
  agrupar_por: z.array(z.string()).max(3).optional(),
  metricas: z.array(metricSchema).min(1).max(8).optional().describe("Padrão: contagem."),
  filtros: z.array(filterSchema).max(10).optional(),
  limite: z.number().int().min(1).max(MAX_GROUP_ROWS).optional().describe(`Grupos devolvidos (padrão 100, máximo ${MAX_GROUP_ROWS}).`),
});

const aggregateTable: ToolDefinition = {
  name: "agregar_tabela",
  title: "Agregar tabela",
  description:
    "Soma, média, mínimo, máximo e contagem de uma tabela, com agrupamento opcional (ex.: soma de totalBrl por competência). Somente leitura.",
  schema: aggregateSchema,
  async run(args: z.infer<typeof aggregateSchema>, context) {
    const table = findTable(context, args.tabela);
    const delegate = delegateOf(context, table);
    const where = { ...(await baseWhere(context, table)), ...buildWhere(table.columnMap, args.filtros) };
    const plan = buildAggregate(table.columnMap, args.metricas ?? [{ funcao: "contagem" }]);
    const by = buildGroupBy(table.columnMap, args.agrupar_por);
    const prefixes = { contagem: "_count", soma: "_sum", media: "_avg", minimo: "_min", maximo: "_max" } as const;

    function readMetrics(row: Record<string, unknown>) {
      return Object.fromEntries(
        plan.outputs.map((output) => {
          const group = row[prefixes[output.funcao]] as Record<string, unknown> | number | undefined;
          const value = output.column === null ? (group as Record<string, unknown>)?._all : (group as Record<string, unknown>)?.[output.column];
          return [output.name, toPlain(value)];
        }),
      );
    }

    if (by.length === 0) {
      const row = await delegate.aggregate({ where, ...plan.args });
      return { table: table.name, rows: 1, payload: { tabela: table.name, grupos: [readMetrics(row)] } };
    }

    const limit = args.limite ?? 100;
    const rows = await delegate.groupBy({
      by,
      where,
      ...plan.args,
      orderBy: by.map((name) => ({ [name]: "asc" })),
      take: limit,
    });

    return {
      table: table.name,
      rows: rows.length,
      payload: {
        tabela: table.name,
        agrupado_por: by,
        quantidade: rows.length,
        grupos: rows.map((row) => ({ ...Object.fromEntries(by.map((name) => [name, toPlain(row[name])])), ...readMetrics(row) })),
      },
    };
  },
};

const NO_MONTHS = { mensagem: "Não há competências na carteira." };

/**
 * A competência pedida (ou a mais recente) ou a resposta de por que não há. Pedir um mês que não existe não
 * devolve outro em silêncio: a resposta diz quais existem. Erro de banco não passa por aqui: sobe como erro
 * da ferramenta (spec 117).
 */
async function monthOrAnswer(month: string | undefined) {
  const { months, selected } = await getMonthContext(month);

  if (!selected) {
    return { answer: NO_MONTHS };
  }

  if (month && selected.month !== month) {
    return {
      answer: {
        mensagem: `A competência ${month} não existe na carteira. Competências: ${months.map((entry) => entry.month).join(", ")}.`,
      },
    };
  }

  return { selected };
}

const overview: ToolDefinition = {
  name: "visao_geral_investimentos",
  title: "Visão geral dos investimentos",
  description:
    "O mesmo cálculo da tela Visão Geral: patrimônio da competência, variações no mês e em 12 meses, rendimento sem aportes e retiradas, distribuição por classe e moeda e o histórico mensal. Dinheiro em reais volta como texto com duas casas ('1234.56'). Use para citar os números que o usuário vê.",
  schema: monthSchema,
  async run(args: z.infer<typeof monthSchema>, context) {
    return runAsUser(context.userId, async () => {
      const { selected, answer } = await monthOrAnswer(args.mes);

      if (!selected) {
        return { payload: answer };
      }

      const data = await getOverviewData(selected.referenceDate);
      return { payload: data ? toPlain(overviewForMcp(data)) : { mensagem: `A competência ${selected.month} não tem posições.` } };
    });
  },
};

const allocation: ToolDefinition = {
  name: "alocacao_vs_metas",
  title: "Alocação contra as metas",
  description:
    "O mesmo cálculo da tela de alocação: quanto cada classe vale na competência, a meta, a diferença e o que foge da tolerância (rebalanceamento). Dinheiro em reais volta como texto com duas casas ('1234.56').",
  schema: monthSchema,
  async run(args: z.infer<typeof monthSchema>, context) {
    return runAsUser(context.userId, async () => {
      const { selected, answer } = await monthOrAnswer(args.mes);

      if (!selected) {
        return { payload: answer };
      }

      const data = await getAllocationOverview(selected.referenceDate);
      return { payload: data ? toPlain(allocationForMcp(data)) : { mensagem: `A competência ${selected.month} não tem posições.` } };
    });
  },
};

export const READ_TOOLS: readonly ToolDefinition[] = [listTables, queryTable, aggregateTable, overview, allocation];

let cachedRegistry: ExposedTable[] | null = null;

function registryFor(prisma: PrismaClient) {
  return (cachedRegistry ??= buildTableRegistry(readRuntimeModels(prisma), readNullableFields(prisma)));
}

/** Contexto de uma chamada: o cliente do usuário e as tabelas das áreas que ele tem agora. */
export async function createToolContext({ userId, connectionId, origin }: Pick<Context, "userId" | "connectionId" | "origin">): Promise<Context> {
  const base = getPrismaClient();

  if (!base) {
    throw new ToolInputError("Banco de dados não configurado.");
  }

  const access = await readUserAccess(base, userId);
  const db = scopedPrisma(base, userId);
  let symbols: Promise<string[]> | null = null;

  return {
    userId,
    connectionId,
    origin,
    db,
    tables: tablesForModules(registryFor(base), access.modules),
    quoteSymbols: () => (symbols ??= quoteSymbolsOf(db)),
  };
}
