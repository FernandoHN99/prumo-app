import type { DateOnly, DateRange, PerZone } from "@/modules/training/domain/training";

// Portas de Treinos (spec 144). A fonte (hoje o MCP da Garmin) e o banco ficam atrás delas.

export type SourceDay = { date: DateOnly; totalKcal: number; activeKcal: number; restingKcal: number; steps: number | null };

export type SourceActivity = {
  externalId: string;
  typeKey: string;
  name: string;
  startedAt: Date;
  date: DateOnly;
  durationSeconds: number;
  distanceMeters: number | null;
  kcal: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  /** Segundos em cada zona, da 1 à 5; nulo se a fonte não informou. */
  zoneSeconds: PerZone | null;
};

export interface TrainingSource {
  /** O dia da atividade mais antiga; nulo se não há nenhuma. */
  firstActivityDay(): Promise<DateOnly | null>;
  days(range: DateRange): Promise<SourceDay[]>;
  activities(range: DateRange): Promise<SourceActivity[]>;
  /** O início de cada zona cardíaca, em bpm; nulo se não há zonas definidas. */
  heartZones(): Promise<PerZone | null>;
}

export interface TrainingRepository {
  /** Quando foi a última sincronização gravada; nulo sem dados. */
  lastSyncedAt(): Promise<Date | null>;
  saveDays(days: readonly SourceDay[], syncedAt: Date): Promise<void>;
  saveActivities(activities: readonly SourceActivity[], syncedAt: Date): Promise<void>;
  saveHeartZones(floors: PerZone, syncedAt: Date): Promise<void>;
  /** Apaga as atividades do intervalo que a fonte já não tem; devolve quantas. */
  removeMissing(range: DateRange, keptExternalIds: readonly string[]): Promise<number>;
}
