import type { PrismaClient } from "@/generated/prisma/client";
import { scopedPrisma } from "@/lib/scoped-prisma";
import type { DefaultTargetsSource } from "@/modules/portfolio/application/ports/target-plans";
import { EnsureDefaultTargetPlanUseCase, SaveTargetPlanUseCase } from "@/modules/portfolio/application/use-cases/targets/target-plans";
import { PrismaTargetPlansUnitOfWork } from "@/modules/portfolio/infrastructure/prisma/prisma-target-plans";

// Raiz de composição das metas de alocação (spec 142, F4b), presas ao usuário informado.

type Dependencies = { prisma: PrismaClient; userId: string };

const unitOfWork = ({ prisma, userId }: Dependencies) => new PrismaTargetPlansUnitOfWork(scopedPrisma(prisma, userId));

export const makeSaveTargetPlan = (dependencies: Dependencies) => new SaveTargetPlanUseCase(unitOfWork(dependencies));

export const makeEnsureDefaultTargetPlan = (dependencies: Dependencies, source: DefaultTargetsSource) =>
  new EnsureDefaultTargetPlanUseCase(unitOfWork(dependencies), source);
