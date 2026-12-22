import { systemClock, type Clock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import type { TrainingSource } from "@/modules/training/application/ports/training";
import { SyncTrainingUseCase } from "@/modules/training/application/use-cases/sync-training";
import { PrismaTrainingUnitOfWork } from "@/modules/training/infrastructure/prisma/prisma-training";

// Raiz de composição de Treinos (spec 144). O cliente recebido já vem preso ao usuário.

export const makeSyncTraining = ({ prisma, source, clock = systemClock }: { prisma: PrismaClient; source: TrainingSource; clock?: Clock }) =>
  new SyncTrainingUseCase(source, new PrismaTrainingUnitOfWork(prisma), clock);
