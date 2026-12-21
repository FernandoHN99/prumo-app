import { systemClock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import { memoryUndoStore } from "@/lib/memory-undo-store";
import type { OvertimeUndoEntry } from "@/modules/income/application/ports/overtime";
import { OvertimeEditing } from "@/modules/income/application/use-cases/overtime-editing";
import { PrismaOvertimeUnitOfWork } from "@/modules/income/infrastructure/prisma/prisma-overtime";

// Raiz de composição das horas extras (spec 142, F5): o cliente preso ao usuário (`getIncomeContext`) e o desfazer em
// memória.

const undo = memoryUndoStore<OvertimeUndoEntry>("overtimeUndo");

export function makeOvertimeEditing({ prisma, userId }: { prisma: PrismaClient; userId: string }) {
  return new OvertimeEditing({ unitOfWork: new PrismaOvertimeUnitOfWork(prisma), undo, userId, clock: systemClock });
}
