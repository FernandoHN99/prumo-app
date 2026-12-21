import type { PrismaClient } from "@/generated/prisma/client";
import { SCOPED_USER } from "@/lib/user-db";
import { ExtractionError, type ExtractionErrorCode } from "@/modules/documents/domain/extractor";

// Registro das chamadas ao provedor de IA (spec 101): o que saiu do app, sem o
// conteúdo, e o limite diário por usuário que protege a cota e o custo.

export const DEFAULT_DAILY_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export function dailyLimit(env: Record<string, string | undefined> = process.env) {
  const configured = Number(env.AI_DAILY_LIMIT);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_DAILY_LIMIT;
}

/** Recusa a chamada quando o usuário já usou o limite nas últimas 24 horas. */
export async function assertUnderDailyLimit(prisma: PrismaClient, limit: number, now = new Date()) {
  const used = await prisma.documentExtraction.count({ where: { createdAt: { gte: new Date(now.getTime() - DAY_MS) } } });

  if (used >= limit) {
    throw new ExtractionError("LIMIT_REACHED", `Você já leu ${used} documentos nas últimas 24 horas (o limite é ${limit}). Tente amanhã.`);
  }
}

export type ExtractionRecord = {
  kind: string;
  provider: string;
  model: string;
  inputChars: number;
  durationMs: number;
  warnings?: number;
  errorCode?: ExtractionErrorCode;
};

/** Grava a chamada, com sucesso ou falha. Não guarda o texto nem o resultado. */
export async function recordExtraction(prisma: PrismaClient, record: ExtractionRecord) {
  await prisma.documentExtraction.create({
    data: {
      userId: SCOPED_USER,
      kind: record.kind,
      provider: record.provider,
      model: record.model,
      status: record.errorCode ? "FAILED" : "SUCCEEDED",
      errorCode: record.errorCode ?? null,
      inputChars: record.inputChars,
      warnings: record.warnings ?? 0,
      durationMs: record.durationMs,
    },
  });
}
