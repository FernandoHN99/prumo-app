import type { Clock } from "@/core/clock";
import type { UnitOfWork } from "@/core/unit-of-work";
import { businessToday } from "@/lib/competence";
import type { TrainingRepository, TrainingSource } from "@/modules/training/application/ports/training";
import { addDays, type DateOnly, type DateRange } from "@/modules/training/domain/training";

/** Quantos dias cada execução relê, para pegar o que o relógio enviou atrasado e o que foi editado ou apagado. */
export const SYNC_WINDOW_DAYS = 14;

export type SyncResult = DateRange & { days: number; activities: number; removed: number };

/**
 * Traz da fonte o gasto por dia e os treinos. Sem dados no banco, carrega desde a primeira atividade; depois, relê os
 * últimos dias, voltando até a última sincronização se ela for mais antiga. Repetir não duplica. A leitura acontece antes da transação: se a fonte falhar, nada muda.
 */
export class SyncTrainingUseCase {
  constructor(
    private readonly source: TrainingSource,
    private readonly unitOfWork: UnitOfWork<TrainingRepository>,
    private readonly clock: Clock,
  ) {}

  async execute({ from }: { from?: DateOnly } = {}): Promise<SyncResult> {
    const now = this.clock.now();
    const to = businessToday(now);
    const windowStart = addDays(to, -(SYNC_WINDOW_DAYS - 1));
    const lastSync = await this.unitOfWork.run((repository) => repository.lastSyncedAt());
    const resume = lastSync ? [windowStart, businessToday(lastSync)].sort()[0] : ((await this.source.firstActivityDay()) ?? windowStart);
    const range = { from: from ?? resume, to };

    const days = await this.source.days(range);
    const activities = await this.source.activities(range);

    const removed = await this.unitOfWork.run(async (repository) => {
      await repository.saveDays(days, now);
      await repository.saveActivities(activities, now);
      return repository.removeMissing(
        range,
        activities.map((activity) => activity.externalId),
      );
    });

    return { ...range, days: days.length, activities: activities.length, removed };
  }
}
