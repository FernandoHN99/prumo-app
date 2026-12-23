import { systemClock, type Clock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import type { RecoverySource } from "@/modules/recovery/application/ports/recovery";
import { SyncRecoveryUseCase } from "@/modules/recovery/application/use-cases/sync-recovery";
import { PrismaRecoveryUnitOfWork } from "@/modules/recovery/infrastructure/prisma/prisma-recovery";

// Raiz de composição de Recuperação (spec 147). O cliente recebido já vem preso ao usuário.

export const makeSyncRecovery = ({ prisma, source, clock = systemClock }: { prisma: PrismaClient; source: RecoverySource; clock?: Clock }) =>
  new SyncRecoveryUseCase(source, new PrismaRecoveryUnitOfWork(prisma), clock);
