import { fixedClock } from "@/core/clock";
import { getPrismaClient } from "@/lib/prisma";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import { toRolloverOutcome } from "@/modules/portfolio/application/use-cases/roll-months";
import { makeAcknowledgeRolloverNotice, makeGetRolloverNotice, makeRollMonths } from "@/modules/portfolio/composition/month-rollover";
import type { MonthRolloverOutcome, RolloverNotice } from "@/modules/portfolio/domain/month-rollover";

// Virada de mês (specs 021, 078 e 141). A regra está no caso de uso `RollMonthsUseCase`; aqui ficam só as entradas
// de cada chamador: a tela e o MCP (o usuário da operação) e o job (cada conta com Investimentos).

const UNAVAILABLE: MonthRolloverOutcome = { state: "unavailable", message: "O banco de dados não está configurado." };

async function forCurrentUser(now: Date) {
  const prisma = getPrismaClient();

  if (!prisma) {
    return null;
  }

  return { prisma, userId: await assertModuleAccess("INVESTMENTS"), clock: fixedClock(now) };
}

/**
 * Virada pedida pelo usuário (MCP `virar_mes`, primeira competência pela tela): fecha os meses encerrados e cria os
 * que faltam, sem o aviso de criação automática.
 */
export async function ensureMonthsUpToDate(today: Date = new Date()): Promise<MonthRolloverOutcome> {
  const dependencies = await forCurrentUser(today);

  if (!dependencies) {
    return UNAVAILABLE;
  }

  const result = await makeRollMonths(dependencies).execute({ automatic: false });
  return result.isRight() ? toRolloverOutcome(result.value) : { state: "unavailable", message: result.value.message };
}

/**
 * Virada na abertura do app (D3 da spec 141): se o job ainda não virou o mês, o app vira sozinho, sem perguntar, e
 * os meses criados entram no aviso.
 */
export async function runAutomaticRollover(now: Date = new Date()): Promise<MonthRolloverOutcome> {
  const dependencies = await forCurrentUser(now);

  if (!dependencies) {
    return UNAVAILABLE;
  }

  const result = await makeRollMonths(dependencies).execute({ automatic: true });
  return result.isRight() ? toRolloverOutcome(result.value) : { state: "unavailable", message: result.value.message };
}

/** Meses criados sozinhos ainda sem o OK do usuário (D4 da spec 141). */
export async function readRolloverNotice(now: Date = new Date()): Promise<RolloverNotice | null> {
  const dependencies = await forCurrentUser(now);

  if (!dependencies) {
    return null;
  }

  const result = await makeGetRolloverNotice(dependencies).execute();
  return result.isRight() ? result.value : null;
}

export async function acknowledgeRolloverNotice(monthIds: readonly string[], now: Date = new Date()) {
  const dependencies = await forCurrentUser(now);

  if (!dependencies) {
    return 0;
  }

  const result = await makeAcknowledgeRolloverNotice(dependencies).execute({ monthIds });
  return result.isRight() ? result.value.acknowledged : 0;
}
