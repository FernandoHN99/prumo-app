import type { PrismaClient } from "@/generated/prisma/client";
import { getFileStorage } from "@/modules/documents/application/file-storage";
import { DietEditing } from "@/modules/diet/application/use-cases/diet-editing";
import { PrismaDietUnitOfWork } from "@/modules/diet/infrastructure/prisma/prisma-diet";

// Raiz de composição da Dieta (spec 142, F5): o cliente preso ao usuário (`getDietContext`) e o armazenamento do app.

export function makeDietEditing({ prisma, userId }: { prisma: PrismaClient; userId: string }) {
  return new DietEditing({ unitOfWork: new PrismaDietUnitOfWork(prisma), storage: getFileStorage(), userId });
}
