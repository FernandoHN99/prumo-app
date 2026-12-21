import { fixedClock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import { toRolloverOutcome } from "@/modules/portfolio/application/use-cases/roll-months";
import { makeRollMonths } from "@/modules/portfolio/composition/month-rollover";
import type { MonthRolloverOutcome } from "@/modules/portfolio/domain/month-rollover";

// Virada automática pelo job agendado (spec 141). Fica fora de `month-rollover.ts` porque o job roda sem sessão e
// sem o Next.js: este arquivo não importa nada da sessão nem das concessões da tela.

export type AccountRollover = { userId: string; outcome: MonthRolloverOutcome };

/**
 * Passo do job agendado (spec 141): vira o mês de cada conta com Investimentos ligado e ao menos uma competência. A
 * conta sem competência ganha a primeira ao abrir o app (spec 055). A falha de uma conta não impede as outras.
 */
export async function rollMonthsForAllAccounts(prisma: PrismaClient, now: Date = new Date()): Promise<AccountRollover[]> {
  const accounts = await prisma.moduleGrant.findMany({
    where: { module: "INVESTMENTS", user: { months: { some: {} } } },
    orderBy: { userId: "asc" },
    select: { userId: true },
  });
  const reports: AccountRollover[] = [];

  for (const { userId } of accounts) {
    try {
      const result = await makeRollMonths({ prisma, userId, clock: fixedClock(now) }).execute({ automatic: true });
      reports.push({ userId, outcome: result.isRight() ? toRolloverOutcome(result.value) : { state: "unavailable", message: result.value.message } });
    } catch (error) {
      reports.push({ userId, outcome: { state: "unavailable", message: error instanceof Error ? error.message.slice(0, 300) : "Falha inesperada." } });
    }
  }

  return reports;
}
