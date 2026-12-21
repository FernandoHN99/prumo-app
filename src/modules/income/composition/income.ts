import { systemClock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import { removeStoredObjects } from "@/modules/income/application/income-documents";
import { IncomeEditing } from "@/modules/income/application/use-cases/income-editing";
import { memoryIncomeUndoStore } from "@/modules/income/infrastructure/memory/income-undo-store";
import { PrismaIncomeUnitOfWork } from "@/modules/income/infrastructure/prisma/prisma-income";

// Raiz de composição de Renda (spec 142, F5): o cliente preso ao usuário (`getIncomeContext`), o desfazer em memória e
// a remoção dos arquivos dos anexos pelo armazenamento do app.

export function makeIncomeEditing({ prisma, userId }: { prisma: PrismaClient; userId: string }) {
  return new IncomeEditing({
    unitOfWork: new PrismaIncomeUnitOfWork(prisma),
    undo: memoryIncomeUndoStore,
    files: { remove: (files) => removeStoredObjects(files) },
    userId,
    clock: systemClock,
  });
}
