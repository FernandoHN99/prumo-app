import type { UnitOfWork } from "@/core/unit-of-work";
import type { SourceActivity, SourceDay, TrainingRepository, TrainingSource } from "@/modules/training/application/ports/training";
import type { DateRange, PerZone } from "@/modules/training/domain/training";

export class InMemoryTrainingRepository implements TrainingRepository, UnitOfWork<TrainingRepository> {
  readonly days = new Map<string, SourceDay>();
  readonly activities = new Map<string, SourceActivity>();

  zones: PerZone | null = null;
  syncedAt: Date | null = null;

  run<T>(work: (repository: TrainingRepository) => Promise<T>) {
    return work(this);
  }

  async lastSyncedAt() {
    return this.syncedAt;
  }

  async saveDays(days: readonly SourceDay[], syncedAt: Date) {
    this.syncedAt = syncedAt;
    for (const day of days) this.days.set(day.date, day);
  }

  async saveActivities(activities: readonly SourceActivity[]) {
    for (const activity of activities) this.activities.set(activity.externalId, activity);
  }

  async saveHeartZones(floors: PerZone) {
    this.zones = floors;
  }

  async removeMissing({ from, to }: DateRange, kept: readonly string[]) {
    const gone = [...this.activities.values()].filter((activity) => activity.date >= from && activity.date <= to && !kept.includes(activity.externalId));
    for (const activity of gone) this.activities.delete(activity.externalId);
    return gone.length;
  }
}

export class InMemoryTrainingSource implements TrainingSource {
  readonly asked: DateRange[] = [];

  constructor(
    public days_: SourceDay[] = [],
    public activities_: SourceActivity[] = [],
    public zones_: PerZone | null = null,
  ) {}

  async firstActivityDay() {
    return this.activities_.map((activity) => activity.date).sort()[0] ?? null;
  }

  async days(range: DateRange) {
    this.asked.push(range);
    return this.days_.filter((day) => day.date >= range.from && day.date <= range.to);
  }

  async heartZones() {
    return this.zones_;
  }

  async activities(range: DateRange) {
    return this.activities_.filter((activity) => activity.date >= range.from && activity.date <= range.to);
  }
}
