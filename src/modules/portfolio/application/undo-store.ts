import { Prisma } from "@/generated/prisma/client";
import { SCOPED_USER, undoEnabled } from "@/lib/user-db";

// Depósito do desfazer das alterações de uma competência (spec 117). Antes era um `Map` na
// memória do processo, que some entre instâncias e em cada reinício; agora fica na tabela
// `portfolio_undo_entries`, dentro da mesma transação da alteração: só existe desfazer de
// alteração que foi gravada. O cliente com escopo (`SCOPED_USER`) cuida do dono: só ele lê e
// apaga a própria entrada. Dado operacional de dez minutos, fora do backup e do MCP.

type Transaction = Prisma.TransactionClient;

export const UNDO_TTL_MS = 10 * 60 * 1000;

const DECIMAL_KEY = "$decimal";
const DATE_KEY = "$date";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Texto estável de `Decimal` e `Date` dentro do JSON, para a entrada voltar com os mesmos tipos. */
export function encodeUndo(value: unknown): unknown {
  if (Prisma.Decimal.isDecimal(value)) {
    return { [DECIMAL_KEY]: (value as Prisma.Decimal).toString() };
  }

  if (value instanceof Date) {
    return { [DATE_KEY]: value.toISOString() };
  }

  if (Array.isArray(value)) {
    return value.map(encodeUndo);
  }

  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, encodeUndo(entry)]),
    );
  }

  return value;
}

export function decodeUndo(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(decodeUndo);
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);

    if (keys.length === 1 && keys[0] === DECIMAL_KEY && typeof record[DECIMAL_KEY] === "string") {
      return new Prisma.Decimal(record[DECIMAL_KEY]);
    }

    if (keys.length === 1 && keys[0] === DATE_KEY && typeof record[DATE_KEY] === "string") {
      return new Date(record[DATE_KEY]);
    }

    return Object.fromEntries(keys.map((key) => [key, decodeUndo(record[key])]));
  }

  return value;
}

/**
 * Guarda a entrada do desfazer na transação da alteração e devolve o código. Sem desfazer na operação
 * (o MCP, que não o tem), não grava nada e devolve `undefined`. As entradas vencidas do usuário saem junto.
 */
export async function saveUndoEntry(transaction: Transaction, entry: object): Promise<string | undefined> {
  if (!undoEnabled()) {
    return undefined;
  }

  const now = Date.now();
  await transaction.portfolioUndoEntry.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });

  const created = await transaction.portfolioUndoEntry.create({
    data: {
      userId: SCOPED_USER,
      entry: encodeUndo(entry) as Prisma.InputJsonValue,
      expiresAt: new Date(now + UNDO_TTL_MS),
    },
    select: { id: true },
  });

  return created.id;
}

/** Lê a entrada, ainda válida e do usuário, sem consumi-la. Código estranho, vencido ou de outro usuário: nulo. */
export async function readUndoEntry<T>(transaction: Transaction, token: string): Promise<T | null> {
  if (!UUID.test(token)) {
    return null;
  }

  const row = await transaction.portfolioUndoEntry.findFirst({
    where: { id: token, expiresAt: { gt: new Date() } },
    select: { entry: true },
  });

  return row ? (decodeUndo(row.entry) as T) : null;
}

/**
 * Consome a entrada: ela só vale uma vez. Duas chamadas ao mesmo tempo se esperam na linha, e só a primeira
 * apaga uma linha. Dentro da transação da restauração: se ela falhar, a entrada continua valendo.
 */
export async function consumeUndoEntry(transaction: Transaction, token: string) {
  const removed = await transaction.portfolioUndoEntry.deleteMany({ where: { id: token } });
  return removed.count === 1;
}

/**
 * Apaga as entradas vencidas de todos os usuários. Roda no job agendado, com o cliente sem escopo: quem para de
 * editar não deixa a última fotografia do mês para sempre na tabela.
 */
export async function pruneExpiredUndoEntries(client: { portfolioUndoEntry: { deleteMany(args: { where: { expiresAt: { lt: Date } } }): Promise<unknown> } }) {
  await client.portfolioUndoEntry.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
