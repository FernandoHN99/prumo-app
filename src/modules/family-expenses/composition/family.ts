import { systemClock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  CreateContactUseCase,
  CreateEntryUseCase,
  DeleteContactUseCase,
  DeleteEntriesUseCase,
  ReopenEntryUseCase,
  RenameContactUseCase,
  SettleEntriesUseCase,
  UndoFamilyChangeUseCase,
  UpdateEntryUseCase,
  UpdateSeriesUseCase,
  type FamilyDependencies,
} from "@/modules/family-expenses/application/use-cases/family-editing";
import { memoryFamilyUndoStore } from "@/modules/family-expenses/infrastructure/memory/family-undo-store";
import { PrismaFamilyUnitOfWork } from "@/modules/family-expenses/infrastructure/prisma/prisma-family";

// Raiz de composição de Gastos familiares (spec 142, F5). O cliente recebido já vem preso ao usuário
// (`getFamilyContext`).

export function familyDependencies({ prisma, userId }: { prisma: PrismaClient; userId: string }): FamilyDependencies {
  return { unitOfWork: new PrismaFamilyUnitOfWork(prisma, userId), undo: memoryFamilyUndoStore, userId, clock: systemClock };
}

export const familyUseCases = (dependencies: FamilyDependencies) => ({
  createEntry: new CreateEntryUseCase(dependencies),
  updateEntry: new UpdateEntryUseCase(dependencies),
  updateSeries: new UpdateSeriesUseCase(dependencies),
  deleteEntries: new DeleteEntriesUseCase(dependencies),
  settleEntries: new SettleEntriesUseCase(dependencies),
  reopenEntry: new ReopenEntryUseCase(dependencies),
  undo: new UndoFamilyChangeUseCase(dependencies),
  renameContact: new RenameContactUseCase(dependencies),
  createContact: new CreateContactUseCase(dependencies),
  deleteContact: new DeleteContactUseCase(dependencies),
});
