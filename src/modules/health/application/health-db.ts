import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { scopedPrisma } from "@/lib/user-db";
import { assertModuleAccess } from "@/modules/access/application/module-access";

import { HealthEditError } from "@/modules/health/domain/health-rules";

// O erro da Saúde mora no domínio (spec 142); reexportado para quem já o importa daqui.
export { HealthEditError };

/**
 * Cliente dos dados de Saúde (spec 120): só depois de conferir a concessão `HEALTH`, e restrito ao
 * usuário da operação. Leituras, gravações, backup, MCP e roteiros passam por aqui, inclusive
 * (`runAsUser`) fora de um pedido do navegador.
 */
export async function getHealthDb(): Promise<PrismaClient> {
  return (await getHealthContext()).prisma;
}

/** O cliente da área e o usuário dele, para quem precisa guardar o dono. */
export async function getHealthContext(): Promise<{ prisma: PrismaClient; userId: string }> {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new HealthEditError("O banco de dados não está disponível.");
  }

  const userId = await assertModuleAccess("HEALTH");
  return { prisma: scopedPrisma(prisma, userId), userId };
}
