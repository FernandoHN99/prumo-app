import type { Either } from "@/core/either";
import { getPrismaClient } from "@/lib/prisma";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import { getAllocationOverview } from "@/modules/portfolio/application/get-allocation-overview";
import { makeEnsureDefaultTargetPlan, makeSaveTargetPlan } from "@/modules/portfolio/composition/target-plans";
import { buildDefaultTargets } from "@/modules/portfolio/domain/default-targets";
import { TargetPlanError, type TargetPlanSubmission } from "@/modules/portfolio/domain/target-plan-rules";

// Metas de alocação (specs 048, 054 e 140). Desde a F4b da spec 142 a regra está em `domain/target-plan-rules.ts` e nos
// casos de uso de `use-cases/targets/`; aqui ficam as entradas da tela, do MCP, da abertura e do backup.

export { TargetPlanError } from "@/modules/portfolio/domain/target-plan-rules";
export type { DefaultTargetPlanOutcome } from "@/modules/portfolio/application/use-cases/targets/target-plans";

async function dependencies() {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new TargetPlanError("O banco de dados não está disponível.");
  }

  return { prisma, userId: await assertModuleAccess("INVESTMENTS") };
}

function unwrap<T>(result: Either<TargetPlanError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }

  return result.value;
}

export async function saveTargetPlan(input: TargetPlanSubmission) {
  return unwrap(await makeSaveTargetPlan(await dependencies()).execute(input));
}

/**
 * Sem plano de metas ativo, cria as metas padrão a partir das categorias da competência mais recente (spec 048). Roda
 * na checagem de abertura, ao abrir a configuração e depois de restaurar um backup.
 */
export async function ensureDefaultTargetPlan() {
  const source = {
    build: async () => {
      const overview = await getAllocationOverview();
      return overview ? buildDefaultTargets(overview.aggregates) : [];
    },
  };

  return unwrap(await makeEnsureDefaultTargetPlan(await dependencies(), source).execute());
}
