import { businessToday } from "@/lib/competence";
import { getRecoveryContext } from "@/modules/recovery/application/recovery-db";
import { settleDay, type RecoveryDayRecord } from "@/modules/recovery/domain/recovery";
import { coveredRange, type DateRange } from "@/modules/training/domain/training";

// Leitura de Recuperação (spec 147), usada pela tela e pelo MCP.

export type RecoveryView = {
  days: RecoveryDayRecord[];
  /** Do primeiro dia com dado ao dia da última sincronização. */
  covered: DateRange;
  /** Instante ISO da última sincronização; nulo se nunca houve. */
  lastSync: string | null;
};

export async function getRecoveryView({ now = new Date() }: { now?: Date } = {}): Promise<RecoveryView> {
  const { prisma } = await getRecoveryContext();
  const rows = await prisma.recoveryDay.findMany({ orderBy: { date: "asc" } });
  const synced = rows.reduce<Date | null>((latest, row) => (latest && latest >= row.syncedAt ? latest : row.syncedAt), null);
  const days = rows.map((row) => {
    const date = row.date.toISOString().slice(0, 10);

    return settleDay(
      {
        date,
        sleepSeconds: row.sleepSeconds,
        sleepScore: row.sleepScore,
        hrvMs: row.hrvMs,
        hrvLowMs: row.hrvLowMs,
        hrvHighMs: row.hrvHighMs,
        restingHeartRate: row.restingHeartRate,
        minHeartRate: row.minHeartRate,
        maxHeartRate: row.maxHeartRate,
        stress: row.stress,
        wakeBattery: row.wakeBattery,
      },
      date < businessToday(row.syncedAt),
    );
  });

  return { days, covered: coveredRange(days, [], synced ? businessToday(synced) : null, businessToday(now)), lastSync: synced?.toISOString() ?? null };
}
