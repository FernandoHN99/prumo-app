import type { Clock } from "@/core/clock";
import type { UnitOfWork } from "@/core/unit-of-work";
import { businessToday } from "@/lib/competence";
import type { TrainingRepository, TrainingSource } from "@/modules/training/application/ports/training";
import { resumeFrom } from "@/modules/training/domain/sync-window";
import type { DateOnly, DateRange } from "@/modules/training/domain/training";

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
    const lastSync = await this.unitOfWork.run((repository) => repository.lastSyncedAt());
    const start = from ?? (lastSync ? resumeFrom(to, businessToday(lastSync)) : ((await this.source.firstActivityDay()) ?? resumeFrom(to, null)));
    const range = { from: start, to };

    const days = await this.source.days(range);
    const activities = await this.source.activities(range);
    const zones = await this.source.heartZones();

    const removed = await this.unitOfWork.run(async (repository) => {
      await repository.saveDays(days, now);
      await repository.saveActivities(activities, now);
      if (zones) await repository.saveHeartZones(zones, now);
      return repository.removeMissing(
        range,
        activities.map((activity) => activity.externalId),
      );
    });

    return { ...range, days: days.length, activities: activities.length, removed };
  }
}
