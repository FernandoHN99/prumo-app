import { systemClock, type Clock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  CreateMedicationUseCase,
  DeleteDosesUseCase,
  DeleteMedicationUseCase,
  RegisterDosesUseCase,
  SetMedicationArchivedUseCase,
  UpdateDoseUseCase,
  UpdateMedicationUseCase,
} from "@/modules/health/application/use-cases/health-editing";
import { PrismaHealthUnitOfWork } from "@/modules/health/infrastructure/prisma/prisma-health";

// Raiz de composição da Saúde (spec 142, F5). O cliente recebido já vem preso ao usuário (`getHealthContext`).

export type HealthDependencies = { prisma: PrismaClient; clock?: Clock };

const unitOfWork = ({ prisma }: HealthDependencies) => new PrismaHealthUnitOfWork(prisma);
const clockOf = (dependencies: HealthDependencies) => dependencies.clock ?? systemClock;

export const makeCreateMedication = (dependencies: HealthDependencies) => new CreateMedicationUseCase(unitOfWork(dependencies));
export const makeUpdateMedication = (dependencies: HealthDependencies) => new UpdateMedicationUseCase(unitOfWork(dependencies));
export const makeSetMedicationArchived = (dependencies: HealthDependencies) => new SetMedicationArchivedUseCase(unitOfWork(dependencies), clockOf(dependencies));
export const makeDeleteMedication = (dependencies: HealthDependencies) => new DeleteMedicationUseCase(unitOfWork(dependencies));
export const makeRegisterDoses = (dependencies: HealthDependencies) => new RegisterDosesUseCase(unitOfWork(dependencies), clockOf(dependencies));
export const makeUpdateDose = (dependencies: HealthDependencies) => new UpdateDoseUseCase(unitOfWork(dependencies), clockOf(dependencies));
export const makeDeleteDoses = (dependencies: HealthDependencies) => new DeleteDosesUseCase(unitOfWork(dependencies));
