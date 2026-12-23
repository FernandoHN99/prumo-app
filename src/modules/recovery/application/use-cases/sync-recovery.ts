import type { Clock } from "@/core/clock";
import type { UnitOfWork } from "@/core/unit-of-work";
import { businessToday } from "@/lib/competence";
import type { RecoveryRepository, RecoverySource } from "@/modules/recovery/application/ports/recovery";
import { resumeFrom } from "@/modules/training/domain/sync-window";
import type { DateOnly, DateRange } from "@/modules/training/domain/training";

export type RecoverySyncResult = DateRange & { days: number };

/** Traz da fonte o sono e a recuperação de cada dia, na mesma janela dos Treinos. A leitura vem antes da transação. */
export class SyncRecoveryUseCase {
  constructor(
    private readonly source: RecoverySource,
    private readonly unitOfWork: UnitOfWork<RecoveryRepository>,
    private readonly clock: Clock,
  ) {}

  async execute({ from }: { from?: DateOnly } = {}): Promise<RecoverySyncResult> {
    const now = this.clock.now();
    const to = businessToday(now);
    const lastSync = await this.unitOfWork.run((repository) => repository.lastSyncedAt());
    const start = from ?? (lastSync ? resumeFrom(to, businessToday(lastSync)) : ((await this.source.firstDay()) ?? resumeFrom(to, null)));
    const range = { from: start, to };
    const days = await this.source.days(range);

    await this.unitOfWork.run((repository) => repository.saveDays(days, now));

    return { ...range, days: days.length };
  }
}
