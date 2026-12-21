import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { scopedPrisma } from "@/lib/user-db";
import { assertModuleAccess } from "@/modules/access/application/module-access";

import { DietEditError } from "@/modules/diet/domain/diet-rules";

// O erro mora no domínio (spec 142); reexportado para quem já o importa daqui.
export { DietEditError };

/**
 * Cliente dos dados da Dieta (spec 137): só depois de conferir a concessão `DIET`, e restrito ao usuário da
 * operação. Telas, ações, rotas de arquivo, backup, MCP e a importação passam por aqui (`runAsUser` fora de um
 * pedido do navegador). Não use `getPrismaClient` direto nas tabelas `diet_*`.
 */
export async function getDietContext(): Promise<{ prisma: PrismaClient; userId: string }> {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new DietEditError("O banco de dados não está disponível.");
  }

  const userId = await assertModuleAccess("DIET");
  return { prisma: scopedPrisma(prisma, userId), userId };
}
