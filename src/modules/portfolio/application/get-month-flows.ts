import type { PrismaClient } from "@/generated/prisma/client";
import { buildMonthFlows } from "@/modules/portfolio/domain/projection";

/**
 * O fluxo de cada competência pedida, para o rendimento (specs 124 e 126). Traz também as posições
 * liquidadas, que não contam no patrimônio mas têm as movimentações da saída.
 */
export async function getMonthFlows(prisma: PrismaClient, months: { id: string; month: string }[]) {
  const positions = await prisma.position.findMany({
    select: {
      portfolioMonthId: true,
      accountId: true,
      assetId: true,
      totalBrl: true,
      transactions: { select: { kind: true, amountBrl: true, quantity: true, transferId: true } },
    },
  });
  const byMonth = Map.groupBy(positions, (position) => position.portfolioMonthId);

  return buildMonthFlows(
    months.map(({ id, month }) => ({
      month,
      positions: (byMonth.get(id) ?? []).map((position) => ({
        key: `${position.accountId}:${position.assetId}`,
        totalBrl: position.totalBrl.toNumber(),
        transactions: position.transactions.map((transaction) => ({
          kind: transaction.kind,
          amountBrl: transaction.amountBrl.toNumber(),
          quantity: transaction.quantity.toNumber(),
          transfer: transaction.transferId !== null,
        })),
      })),
    })),
  );
}
