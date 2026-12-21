import { Prisma } from "@/generated/prisma/client";

/**
 * Converte o resultado do Prisma em JSON sem perder precisão: decimais e BigInt
 * viram texto, datas viram ISO 8601 e binários nunca saem (spec 109).
 */
export function toPlain(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (typeof value === "object" && Prisma.Decimal.isDecimal(value)) {
    return (value as Prisma.Decimal).toString();
  }

  if (value instanceof Uint8Array) {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value.map(toPlain);
  }

  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .map(([key, entry]) => [key, toPlain(entry)] as const)
        .filter(([, entry]) => entry !== undefined),
    );
  }

  return value;
}
