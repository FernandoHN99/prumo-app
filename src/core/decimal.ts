import { Prisma } from "@/generated/prisma/client";

// Número decimal exato para dinheiro, quantidades e taxas (spec 142). O domínio importa daqui, nunca do Prisma: o tipo
// é o mesmo `Decimal` (decimal.js) que o banco devolve, e trocar o ORM mexe só neste arquivo.

export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

export function isDecimal(value: unknown): value is Decimal {
  return Prisma.Decimal.isDecimal(value);
}
