import { businessToday } from "@/lib/competence";
import { readUserAccess } from "@/modules/access/application/module-access";
import { getDietOverview } from "@/modules/diet/application/get-diet-view";
import { businessTimeOf } from "@/modules/health/domain/time";
import { getTrainingContext } from "@/modules/training/application/training-db";
import { categoryOf, markImplausible, type DateOnly, type PerZone, type TrainingActivityRecord, type TrainingDayRecord } from "@/modules/training/domain/training";

// Leitura de Treinos (spec 144), usada pelas telas e pelo MCP. Com a Dieta ligada, junta os planos vigentes em cada
// data, para comparar o gasto com as calorias planejadas.

export type PlannedDiet = { label: string; startDate: DateOnly; endDate: DateOnly | null; kcal: number };

export type TrainingView = {
  today: DateOnly;
  /** O dia da última sincronização; nulo se nunca houve. */
  syncedOn: DateOnly | null;
  days: TrainingDayRecord[];
  activities: TrainingActivityRecord[];
  /** Instante ISO da última sincronização; nulo se nunca houve. */
  lastSync: string | null;
  /** O início de cada zona cardíaca, em bpm; nulo se ainda não foi lido. */
  zoneFloors: PerZone | null;
  /** Nulo com a Dieta desligada. */
  diets: PlannedDiet[] | null;
};

const dateOnly = (value: Date) => value.toISOString().slice(0, 10);

type ZoneRow = Record<`zone${1 | 2 | 3 | 4 | 5}Seconds`, number | null>;

function zoneSecondsOf(row: ZoneRow): PerZone | null {
  const zones = [row.zone1Seconds, row.zone2Seconds, row.zone3Seconds, row.zone4Seconds, row.zone5Seconds];
  return zones.every((seconds) => seconds === null) ? null : (zones.map((seconds) => seconds ?? 0) as PerZone);
}

export async function getTrainingView({ now = new Date() }: { now?: Date } = {}): Promise<TrainingView> {
  const { prisma, userId } = await getTrainingContext();
  const [days, activities, zones, { modules }] = await Promise.all([
    prisma.trainingDay.findMany({ orderBy: { date: "asc" } }),
    prisma.trainingActivity.findMany({ orderBy: { startedAt: "desc" } }),
    prisma.trainingHeartZones.findFirst(),
    readUserAccess(prisma, userId),
  ]);
  const synced = [...days, ...activities].reduce<Date | null>((latest, row) => (latest && latest >= row.syncedAt ? latest : row.syncedAt), null);

  return {
    today: businessToday(now),
    syncedOn: synced ? businessToday(synced) : null,
    days: markImplausible(days.map((day) => ({
      date: dateOnly(day.date),
      totalKcal: day.totalKcal,
      activeKcal: day.activeKcal,
      restingKcal: day.restingKcal,
      steps: day.steps,
      complete: dateOnly(day.date) < businessToday(day.syncedAt),
    }))),
    activities: activities.map((activity) => ({
      id: activity.id,
      typeKey: activity.typeKey,
      name: activity.name,
      date: dateOnly(activity.date),
      time: businessTimeOf(activity.startedAt),
      category: categoryOf(activity.typeKey),
      durationSeconds: activity.durationSeconds,
      distanceMeters: activity.distanceMeters,
      kcal: activity.kcal,
      avgHeartRate: activity.avgHeartRate,
      maxHeartRate: activity.maxHeartRate,
      zoneSeconds: zoneSecondsOf(activity),
    })),
    zoneFloors: zones ? [zones.zone1Floor, zones.zone2Floor, zones.zone3Floor, zones.zone4Floor, zones.zone5Floor] : null,
    lastSync: synced?.toISOString() ?? null,
    diets: modules.includes("DIET") ? await plannedDiets(now) : null,
  };
}

async function plannedDiets(now: Date): Promise<PlannedDiet[]> {
  const { plans } = await getDietOverview({ now });

  return plans
    .filter((plan) => plan.kind === "PLAN" && !plan.average.empty)
    .map((plan) => ({ label: plan.label, startDate: plan.startDate, endDate: plan.endDate, kcal: plan.average.macros.kcal }));
}
