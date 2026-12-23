import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { scopedPrisma } from "@/lib/user-db";
import { assertModuleAccess } from "@/modules/access/application/module-access";

/** Cliente dos dados de Recuperação (spec 147): só depois de conferir a concessão `RECOVERY`, e restrito ao usuário. */
export async function getRecoveryContext(): Promise<{ prisma: PrismaClient; userId: string }> {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new Error("O banco de dados não está disponível.");
  }

  const userId = await assertModuleAccess("RECOVERY");
  return { prisma: scopedPrisma(prisma, userId), userId };
}
