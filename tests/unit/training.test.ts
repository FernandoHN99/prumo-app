import assert from "node:assert/strict";
import test from "node:test";

import { fixedClock } from "@/core/clock";
import type { SourceActivity } from "@/modules/training/application/ports/training";
import { SyncTrainingUseCase } from "@/modules/training/application/use-cases/sync-training";
import { categoryOf, coveredRange, markImplausible, plannedKcalOn, summarize, weeklySeries, weekStart, zoneLimits, zoneShares, zoneTotals, mainZone, type TrainingActivityRecord, type TrainingDayRecord } from "@/modules/training/domain/training";
import { GarminTrainingSource } from "@/modules/training/infrastructure/garmin/garmin-training-source";
import { patientCaller } from "@/modules/training/infrastructure/garmin/patient-caller";
import { childEnvironment } from "@/modules/training/infrastructure/garmin/mcp-stdio-client";

import { InMemoryTrainingRepository, InMemoryTrainingSource } from "../support/in-memory/training";

const day = (date: string, totalKcal: number, complete = true): TrainingDayRecord => ({ date, totalKcal, activeKcal: 500, restingKcal: totalKcal - 500, steps: 1000, complete, implausible: false });

const activity = (date: string, category: TrainingActivityRecord["category"], kcal: number): TrainingActivityRecord => ({
  id: `${date}-${category}`,
  typeKey: "x",
  name: "x",
  date,
  time: "10:00",
  category,
  durationSeconds: 3600,
  distanceMeters: null,
  kcal,
  avgHeartRate: null,
  maxHeartRate: null,
  zoneSeconds: null,
});

const source = (externalId: string, date: string): SourceActivity => ({
  externalId,
  typeKey: "strength_training",
  name: "Força",
  startedAt: new Date(`${date}T12:00:00Z`),
  date,
  durationSeconds: 60,
  distanceMeters: null,
  kcal: 100,
  avgHeartRate: null,
  maxHeartRate: null,
  zoneSeconds: null,
});

test("cada tipo cai na sua categoria; desconhecido em Outros", () => {
  assert.equal(categoryOf("strength_training"), "STRENGTH");
  for (const key of ["treadmill_running", "indoor_cycling", "elliptical", "jump_rope", "stair_climbing", "floor_climbing", "lap_swimming"]) assert.equal(categoryOf(key), "CARDIO", key);
  assert.equal(categoryOf("mobility"), "MOBILITY");
  assert.equal(categoryOf("golf"), "OTHER");
});

test("a semana começa na segunda, inclusive quando o dia é domingo", () => {
  assert.equal(weekStart("2026-12-20"), "2026-12-14");
  assert.equal(weekStart("2026-12-21"), "2026-12-21");
});

test("o gasto médio ignora o dia incompleto e não soma os treinos ao dia", () => {
  const range = { from: "2026-12-14", to: "2026-12-20" };
  const summary = summarize([day("2026-12-14", 3000), day("2026-12-15", 2000), day("2026-12-16", 900, false)], [activity("2026-12-14", "CARDIO", 400)], range);

  assert.equal(summary.totalKcalPerDay, 2500);
  assert.equal(summary.completeDays, 2);
  assert.equal(summary.kcal, 400);
  assert.equal(summary.weeks, 1);
});

test("o dia com repouso muito fora do normal sai das médias de gasto, e os treinos dele ficam", () => {
  const raw = (date: string, restingKcal: number, complete = true) => ({ date, totalKcal: restingKcal + 500, activeKcal: 500, restingKcal, steps: null, complete });
  const days = markImplausible([raw("2026-12-14", 12000), raw("2026-12-15", 2000), raw("2026-12-16", 2100), raw("2026-12-17", 1900), raw("2026-12-18", 900), raw("2026-12-19", 700, false)]);
  const range = { from: "2026-12-14", to: "2026-12-20" };

  assert.deepEqual(days.filter((entry) => entry.implausible).map((entry) => entry.date), ["2026-12-14", "2026-12-18"]);

  const summary = summarize(days, [activity("2026-12-14", "CARDIO", 400)], range);
  assert.equal(summary.totalKcalPerDay, 2500);
  assert.equal(summary.completeDays, 3);
  assert.equal(summary.ignoredDays, 2);
  assert.equal(summary.kcal, 400);
  assert.equal(weeklySeries(days, [], range)[0].totalKcalPerDay, 2500);
  assert.deepEqual(markImplausible([]), []);
});

test("o saldo com a dieta compara os mesmos dias: os que têm gasto completo e plano", () => {
  const planned = plannedKcalOn([
    { startDate: "2026-12-15", endDate: null, kcal: 2000 },
    { startDate: "2026-12-01", endDate: "2026-12-15", kcal: 1500 },
  ]);
  const [week] = weeklySeries([day("2026-11-30", 1), day("2026-12-14", 3000), day("2026-12-15", 2600)], [activity("2026-12-15", "STRENGTH", 300)], { from: "2026-12-14", to: "2026-12-20" }, planned);

  assert.equal(planned("2026-12-15"), 2000);
  assert.equal(planned("2026-11-30"), null);
  assert.equal(week.plannedKcalPerDay, 1750);
  assert.equal(week.spentOnPlannedDays, 2800);
  assert.equal(week.plannedDays, 2);
  assert.equal(week.byCategory.STRENGTH.kcal, 300);
});

test("a primeira sincronização carrega desde a primeira atividade; as seguintes, 14 dias, e tiram o apagado", async () => {
  const repository = new InMemoryTrainingRepository();
  const garmin = new InMemoryTrainingSource(
    [{ date: "2026-12-20", totalKcal: 2500, activeKcal: 500, restingKcal: 2000, steps: null }],
    [source("1", "2026-10-01"), source("2", "2026-12-20")],
  );
  const sync = new SyncTrainingUseCase(garmin, repository, fixedClock("2026-12-21T12:00:00Z"));

  assert.deepEqual(await sync.execute(), { from: "2026-10-01", to: "2026-12-21", days: 1, activities: 2, removed: 0 });

  garmin.activities_ = [];
  assert.deepEqual(await sync.execute(), { from: "2026-12-08", to: "2026-12-21", days: 1, activities: 0, removed: 1 });
  assert.deepEqual([...repository.activities.keys()], ["1"]);
});

test("a Garmin: dia sem relógio fica de fora e resposta estranha interrompe", async () => {
  const garmin = new GarminTrainingSource({
    callTool: async () => ({
      data: [
        { calendarDate: "2026-12-19", includesWellnessData: false, calories: { burnedTotal: 2000 } },
        { calendarDate: "2026-12-20", includesWellnessData: true, calories: { burnedTotal: 2500.4, burnedActive: 400, burnedResting: 2100 }, movement: { steps: { value: 10 } } },
      ],
    }),
  });

  assert.deepEqual(await garmin.days({ from: "2026-12-19", to: "2026-12-20" }), [{ date: "2026-12-20", totalKcal: 2500, activeKcal: 400, restingKcal: 2100, steps: 10 }]);
  await assert.rejects(new GarminTrainingSource({ callTool: async () => ({ erro: "x" }) }).activities({ from: "2026-12-19", to: "2026-12-20" }), /formato/);
  await assert.rejects(new GarminTrainingSource({ callTool: async () => ({ no_data: "nada" }) }).activities({ from: "2026-12-19", to: "2026-12-20" }), /vazia/);
  assert.deepEqual(await new GarminTrainingSource({ callTool: async () => ({ results: [] }) }).activities({ from: "2026-12-19", to: "2026-12-20" }), []);
});

test("depois de uma pausa longa, a sincronização volta até a última", async () => {
  const repository = new InMemoryTrainingRepository();
  repository.syncedAt = new Date("2026-11-20T12:00:00Z");
  const sync = new SyncTrainingUseCase(new InMemoryTrainingSource(), repository, fixedClock("2026-12-21T12:00:00Z"));

  assert.equal((await sync.execute()).from, "2026-11-20");
});

test("o período coberto começa no primeiro registro e termina na última sincronização", () => {
  assert.deepEqual(coveredRange([{ date: "2026-12-02" }], [{ date: "2026-12-01" }], "2026-12-10", "2026-12-21"), { from: "2026-12-01", to: "2026-12-10" });
  assert.deepEqual(coveredRange([], [], null, "2026-12-21"), { from: "2026-12-21", to: "2026-12-21" });
});

test("o servidor da Garmin não recebe os segredos do app", () => {
  assert.deepEqual(childEnvironment({ PATH: "/bin", HOME: "/h", GARMIN_PERSONAL_API_KEY: "k", DATABASE_URL: "x", BETTER_AUTH_SECRET: "y", GARMIN_SYNC_USER_EMAIL: "z" }), {
    PATH: "/bin",
    HOME: "/h",
    GARMIN_PERSONAL_API_KEY: "k",
  });
});

test("as zonas somam só os treinos medidos, e sem tempo em zona não há o que mostrar", () => {
  assert.deepEqual(zoneTotals([{ zoneSeconds: [10, 20, 0, 0, 10] }, { zoneSeconds: null }, { zoneSeconds: [0, 0, 0, 0, 40] }]), [10, 20, 0, 0, 50]);
  assert.equal(zoneTotals([{ zoneSeconds: null }, { zoneSeconds: [0, 0, 0, 0, 0] }]), null);
  assert.deepEqual(zoneShares([25, 75, 0, 0, 0]), [0.25, 0.75, 0, 0, 0]);
  assert.equal(mainZone([5, 9, 1, 0, 0]), 1);
  assert.equal(mainZone([0, 0, 0, 0, 0]), null);
  assert.equal(zoneLimits([100, 120, 140, 160, 180], 0), "100 a 119 bpm");
  assert.equal(zoneLimits([100, 120, 140, 160, 180], 4), "180 bpm ou mais");
});

test("a Garmin: zonas ausentes são nulas, e os limites vêm da linha padrão", async () => {
  const base = { activityId: 1, activityName: "Força", activityType: { typeKey: "strength_training" }, startTimeLocal: "2026-12-20 10:00:00", startTimeGMT: "2026-12-20 13:00:00", duration: 60 };
  const garmin = new GarminTrainingSource({
    callTool: async (name) =>
      name === "garmin_get_heart_rate_zones"
        ? {
            results: [
              { sport: "RUNNING", zone1Floor: 1, zone2Floor: 2, zone3Floor: 3, zone4Floor: 4, zone5Floor: 5 },
              { sport: "DEFAULT", zone1Floor: 100, zone2Floor: 120, zone3Floor: 140, zone4Floor: 160, zone5Floor: 180 },
            ],
          }
        : { results: [base, { ...base, activityId: 2, hrTimeInZone_1: 30.4, hrTimeInZone_2: 5 }] },
  });

  assert.deepEqual((await garmin.activities({ from: "2026-12-20", to: "2026-12-20" })).map((entry) => entry.zoneSeconds), [null, [30, 5, 0, 0, 0]]);
  assert.deepEqual(await garmin.heartZones(), [100, 120, 140, 160, 180]);
});

test("passando do limite de consultas, espera o que a Garmin pede; outro erro sobe na hora", async () => {
  const waits: number[] = [];
  const wait = async (seconds: number) => void waits.push(seconds);
  let calls = 0;
  const limited = patientCaller({ callTool: async () => (++calls < 3 ? Promise.reject(new Error('HTTP 429: {"retryInSeconds":7}')) : "ok") }, wait);

  assert.equal(await limited.callTool("x", {}), "ok");
  assert.deepEqual(waits, [8, 8]);
  await assert.rejects(patientCaller({ callTool: async () => Promise.reject(new Error("HTTP 500")) }, wait).callTool("x", {}), /500/);
  await assert.rejects(patientCaller({ callTool: async () => Promise.reject(new Error("HTTP 429")) }, wait).callTool("x", {}), /429/);
  assert.deepEqual(waits.slice(2), [61, 61, 61]);
});
