import type { Prisma } from "@/generated/prisma/client";

// Trava das competências dentro de uma transação (spec 117). Toda gravação que muda
// posições de um mês (edição pelo app, MCP, reprecificação das cotações, job de CDI e
// virada) segura a linha da competência até o fim da transação. Assim duas gravações
// no mesmo mês não leem o saldo antigo uma da outra. A ordem é sempre a de data
// crescente, com o id como desempate: duas transações que travam vários meses não se
// esperam em círculo.

/** Trava as competências pedidas. Vazia não faz nada. */
export async function lockMonths(transaction: Prisma.TransactionClient, monthIds: readonly string[]) {
  const ids = [...new Set(monthIds)];

  if (ids.length === 0) {
    return;
  }

  await transaction.$queryRaw`
    SELECT "id" FROM "portfolio_months"
    WHERE "id" = ANY(${ids}::uuid[])
    ORDER BY "reference_date", "id"
    FOR UPDATE`;
}
