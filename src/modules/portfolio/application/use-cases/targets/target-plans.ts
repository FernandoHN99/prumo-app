import { right, left, type Either } from "@/core/either";
import type { UnitOfWork } from "@/core/unit-of-work";
import type { DefaultTargetsSource, TargetPlansRepository } from "@/modules/portfolio/application/ports/target-plans";
import { planTargetChange, TargetPlanError, type TargetPlanSubmission } from "@/modules/portfolio/domain/target-plan-rules";

/** Salva as metas do plano ativo (spec 054): editadas no lugar, sem versões. */
export class SaveTargetPlanUseCase {
  constructor(private readonly unitOfWork: UnitOfWork<TargetPlansRepository>) {}

  async execute(input: TargetPlanSubmission): Promise<Either<TargetPlanError, { id: string; name: string }>> {
    try {
      return right(
        await this.unitOfWork.run(async (plans) => {
          const active = await plans.findActive();

          if (!active) {
            throw new TargetPlanError("Não existe um plano de metas ativo para editar.");
          }

          const change = planTargetChange(active, input);

          if (change.added.length > 0) {
            await plans.addTargets(active.id, change.added);
          }

          for (const target of change.changed) {
            await plans.setPercentage(active.id, target.key, target.fraction);
          }

          return plans.updatePlan(active.id, { tolerancePercent: change.tolerance, periodStart: change.periodStart });
        }),
      );
    } catch (error) {
      if (error instanceof TargetPlanError) {
        return left(error);
      }
      throw error;
    }
  }
}

export type DefaultTargetPlanOutcome = "created" | "existing" | "no-positions";

/**
 * Sem plano de metas ativo, cria as metas padrão a partir das categorias da competência mais recente (spec 048). O
 * bloqueio evita dois planos criados ao mesmo tempo.
 */
export class EnsureDefaultTargetPlanUseCase {
  constructor(
    private readonly unitOfWork: UnitOfWork<TargetPlansRepository>,
    private readonly source: DefaultTargetsSource,
  ) {}

  async execute(): Promise<Either<TargetPlanError, DefaultTargetPlanOutcome>> {
    if (await this.unitOfWork.run((plans) => plans.hasActive())) {
      return right("existing");
    }

    const targets = await this.source.build();

    if (targets.length === 0) {
      return right("no-positions");
    }

    return right(
      await this.unitOfWork.run(async (plans): Promise<DefaultTargetPlanOutcome> => {
        await plans.lockDefaults();

        if (await plans.hasActive()) {
          return "existing";
        }

        await plans.createDefault(targets);
        return "created";
      }),
    );
  }
}
