import type { RecoveryDayRecord } from "@/modules/recovery/domain/recovery";
import type { DateOnly, DateRange } from "@/modules/training/domain/training";

// Portas de Recuperação (spec 147). A fonte (hoje o MCP da Garmin) e o banco ficam atrás delas.

export interface RecoverySource {
  /** O primeiro dia que vale a pena ler; nulo se a fonte não tem nada. */
  firstDay(): Promise<DateOnly | null>;
  /** Só os dias com algum valor. */
  days(range: DateRange): Promise<RecoveryDayRecord[]>;
}

export interface RecoveryRepository {
  /** Quando foi a última sincronização gravada; nulo sem dados. */
  lastSyncedAt(): Promise<Date | null>;
  /** Cria ou completa cada dia; um valor nulo não apaga o que já estava gravado. */
  saveDays(days: readonly RecoveryDayRecord[], syncedAt: Date): Promise<void>;
}
