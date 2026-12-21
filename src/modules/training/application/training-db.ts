import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { scopedPrisma } from "@/lib/user-db";
import { assertModuleAccess } from "@/modules/access/application/module-access";

/** Cliente dos dados de Treinos (spec 144): só depois de conferir a concessão `TRAINING`, e restrito ao usuário. */
export async function getTrainingContext(): Promise<{ prisma: PrismaClient; userId: string }> {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new Error("O banco de dados não está disponível.");
  }

  const userId = await assertModuleAccess("TRAINING");
  return { prisma: scopedPrisma(prisma, userId), userId };
}
