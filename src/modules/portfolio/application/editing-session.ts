import type { Either } from "@/core/either";
import { getPrismaClient } from "@/lib/prisma";
import { undoEnabled } from "@/lib/user-db";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import type { MonthEditingDependencies } from "@/modules/portfolio/composition/month-editing";
import { MonthEditError } from "@/modules/portfolio/domain/month-edit-rules";

// Entrada comum da edição da carteira (spec 142): o usuário da operação (sessão, MCP ou `runAsUser`), com o desfazer
// ligado só fora do MCP, e o erro esperado lançado como `MonthEditError`, como a tela e o MCP já tratam.

export async function editingDependencies(): Promise<MonthEditingDependencies> {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new MonthEditError("O banco de dados não está disponível.");
  }

  return { prisma, userId: await assertModuleAccess("INVESTMENTS"), undo: undoEnabled() };
}

export function unwrap<T>(result: Either<MonthEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }

  return result.value;
}
