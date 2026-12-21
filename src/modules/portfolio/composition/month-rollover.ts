import { systemClock, type Clock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import { scopedPrisma } from "@/lib/scoped-prisma";
import { RollMonthsUseCase } from "@/modules/portfolio/application/use-cases/roll-months";
import { AcknowledgeRolloverNoticeUseCase, GetRolloverNoticeUseCase } from "@/modules/portfolio/application/use-cases/rollover-notice";
import { PrismaMonthRolloverUnitOfWork } from "@/modules/portfolio/infrastructure/prisma/prisma-month-rollover";
import { registerNotificationSubscribers } from "@/modules/notifications/composition/notifications";

// Raiz de composição da virada (spec 142): liga os casos de uso aos adaptadores do Prisma, presos ao usuário
// informado. Quem chama decide o usuário: a sessão (app), o dono da conexão (MCP) ou cada conta do job.

type Dependencies = { prisma: PrismaClient; userId: string; clock?: Clock };

function unitOfWork({ prisma, userId }: Dependencies) {
  registerNotificationSubscribers();
  return new PrismaMonthRolloverUnitOfWork(scopedPrisma(prisma, userId));
}

export function makeRollMonths(dependencies: Dependencies) {
  return new RollMonthsUseCase(unitOfWork(dependencies), dependencies.clock ?? systemClock);
}

export function makeGetRolloverNotice(dependencies: Dependencies) {
  return new GetRolloverNoticeUseCase(unitOfWork(dependencies));
}

export function makeAcknowledgeRolloverNotice(dependencies: Dependencies) {
  return new AcknowledgeRolloverNoticeUseCase(unitOfWork(dependencies), dependencies.clock ?? systemClock);
}
