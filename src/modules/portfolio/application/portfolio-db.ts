import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { scopedPrisma } from "@/lib/user-db";
import { assertModuleAccess, ModuleAccessError } from "@/modules/access/application/module-access";

/**
 * Cliente dos dados de Investimentos (spec 121): só depois de conferir a concessão `INVESTMENTS`, e
 * restrito ao usuário da operação. Leituras e gravações da carteira, das cotações do usuário e do backup
 * passam por aqui, inclusive pelo MCP e pelos roteiros (`runAsUser`). Sem banco configurado, nulo, como
 * `getUserDb`; sem a concessão, `ModuleAccessError`.
 */
export async function getPortfolioDb(): Promise<PrismaClient | null> {
  const prisma = getPrismaClient();

  if (!prisma) {
    return null;
  }

  return scopedPrisma(prisma, await assertModuleAccess("INVESTMENTS"));
}

/**
 * Como `getPortfolioDb`, mas nulo quando Investimentos está desligado: para o que aparece também fora da área (o topo da
 * Configuração, o título de uma página). Só a falta da concessão vira nulo; qualquer outro erro continua subindo.
 */
export async function getPortfolioDbIfOn(): Promise<PrismaClient | null> {
  try {
    return await getPortfolioDb();
  } catch (error) {
    if (error instanceof ModuleAccessError) {
      return null;
    }

    throw error;
  }
}
