import { systemClock, type Clock } from "@/core/clock";
import type { PrismaClient } from "@/generated/prisma/client";
import { scopedPrisma } from "@/lib/scoped-prisma";
import type { VerifiedTickers } from "@/modules/portfolio/application/ports/month-editing";
import { AddMovementUseCase, RemoveMovementUseCase, UpdateMovementUseCase } from "@/modules/portfolio/application/use-cases/movements/record-movement";
import { LiquidatePositionUseCase } from "@/modules/portfolio/application/use-cases/movements/liquidate-position";
import { AddPositionUseCase } from "@/modules/portfolio/application/use-cases/month-editing/add-position";
import { CloneLatestMonthUseCase } from "@/modules/portfolio/application/use-cases/month-editing/clone-latest-month";
import { EditPositionUseCase } from "@/modules/portfolio/application/use-cases/month-editing/edit-position";
import { MonthEditor } from "@/modules/portfolio/application/use-cases/month-editing/month-editor";
import { RemovePositionUseCase } from "@/modules/portfolio/application/use-cases/month-editing/remove-position";
import { SetMonthOpenUseCase } from "@/modules/portfolio/application/use-cases/month-editing/set-month-open";
import { UndoChangeUseCase } from "@/modules/portfolio/application/use-cases/month-editing/undo-change";
import { UpdateMonthQuotesUseCase } from "@/modules/portfolio/application/use-cases/month-editing/update-month-quotes";
import { PrismaMonthEditUnitOfWork } from "@/modules/portfolio/infrastructure/prisma/prisma-month-editing";
import { readVerifiedTicker } from "@/modules/quotes/application/check-ticker";
import { registerNotificationSubscribers } from "@/modules/notifications/composition/notifications";

// Raiz de composição da edição da carteira (spec 142, F4): liga os casos de uso ao Prisma preso ao usuário informado.
// `undo` liga o desfazer de dez minutos: a tela usa; o MCP não (spec 117).

export type MonthEditingDependencies = { prisma: PrismaClient; userId: string; undo: boolean; clock?: Clock };

function unitOfWork({ prisma, userId }: MonthEditingDependencies) {
  registerNotificationSubscribers();
  return new PrismaMonthEditUnitOfWork(scopedPrisma(prisma, userId));
}

function editor(dependencies: MonthEditingDependencies) {
  return new MonthEditor(unitOfWork(dependencies), dependencies.undo);
}

/** Tickers conferidos pelo usuário (spec 026): o token assinado vale só para ele e para a competência. */
function verifiedTickers(userId: string): VerifiedTickers {
  return { read: (token, monthId) => readVerifiedTicker(token, { userId, monthId }) };
}

export const makeAddPosition = (dependencies: MonthEditingDependencies) =>
  new AddPositionUseCase(editor(dependencies), verifiedTickers(dependencies.userId));
export const makeEditPosition = (dependencies: MonthEditingDependencies) => new EditPositionUseCase(editor(dependencies));
export const makeRemovePosition = (dependencies: MonthEditingDependencies) => new RemovePositionUseCase(editor(dependencies));
export const makeUpdateMonthQuotes = (dependencies: MonthEditingDependencies) => new UpdateMonthQuotesUseCase(editor(dependencies));
export const makeCloneLatestMonth = (dependencies: MonthEditingDependencies) =>
  new CloneLatestMonthUseCase(unitOfWork(dependencies), dependencies.clock ?? systemClock);
export const makeUndoChange = (dependencies: MonthEditingDependencies) => new UndoChangeUseCase(unitOfWork(dependencies));
export const makeSetMonthOpen = (dependencies: MonthEditingDependencies) =>
  new SetMonthOpenUseCase(unitOfWork(dependencies), dependencies.clock ?? systemClock);
export const makeAddMovement = (dependencies: MonthEditingDependencies) =>
  new AddMovementUseCase(editor(dependencies), dependencies.clock ?? systemClock);
export const makeUpdateMovement = (dependencies: MonthEditingDependencies) =>
  new UpdateMovementUseCase(editor(dependencies), dependencies.clock ?? systemClock);
export const makeRemoveMovement = (dependencies: MonthEditingDependencies) => new RemoveMovementUseCase(editor(dependencies));
export const makeLiquidatePosition = (dependencies: MonthEditingDependencies) =>
  new LiquidatePositionUseCase(editor(dependencies), dependencies.clock ?? systemClock);
