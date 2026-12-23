import assert from "node:assert/strict";
import test from "node:test";

import { fixedClock } from "@/core/clock";
import type { RecoveryRepository, RecoverySource } from "@/modules/recovery/application/ports/recovery";
import { SyncRecoveryUseCase } from "@/modules/recovery/application/use-cases/sync-recovery";
import { hrvPosition, latestValue, periodSummary, recoveryWeeks, settleDay, trendSeries, type RecoveryDayRecord } from "@/modules/recovery/domain/recovery";
import { GarminRecoverySource } from "@/modules/recovery/infrastructure/garmin/garmin-recovery-source";
import { formatDifference } from "@/modules/recovery/ui/recovery-format";
import type { DateRange } from "@/modules/training/domain/training";

const day = (date: string, values: Partial<RecoveryDayRecord> = {}): RecoveryDayRecord => ({
  date,
  sleepSeconds: null,
  sleepScore: null,
  hrvMs: null,
  hrvLowMs: null,
  hrvHighMs: null,
  restingHeartRate: null,
  minHeartRate: null,
  maxHeartRate: null,
  stress: null,
  wakeBattery: null,
  ...values,
});

test("o último valor traz a média dos sete dias que terminam nele, sem contar os dias sem dado", () => {
  const days = [day("2026-12-01", { hrvMs: 90 }), day("2026-12-08", { hrvMs: 40 }), day("2026-12-13", { hrvMs: 50 }), day("2026-12-14")];
  const latest = latestValue(days, "hrvMs", { from: "2026-12-10", to: "2026-12-14" });

  assert.equal(latest?.day.date, "2026-12-13");
  assert.equal(latest?.average, 45);
  assert.equal(latestValue(days, "hrvMs", { from: "2026-12-14", to: "2026-12-14" }), null);
});

test("a média segue o período escolhido e só se compara com um período anterior coberto por inteiro", () => {
  const days = [day("2026-12-01", { stress: 20 }), day("2026-12-02", { stress: 40 }), day("2026-12-03", { stress: 50 }), day("2026-12-04"), day("2026-12-05", { stress: 70 })];
  const covered = { from: "2026-12-01", to: "2026-12-05" };

  assert.deepEqual(periodSummary(days, "stress", { from: "2026-12-03", to: "2026-12-04" }, covered), { average: 50, min: 50, max: 50, days: 1, previous: 30 });
  assert.deepEqual(periodSummary(days, "stress", { from: "2026-12-03", to: "2026-12-05" }, covered), { average: 60, min: 50, max: 70, days: 2, previous: null });
  assert.equal(periodSummary(days, "stress", { from: "2026-12-04", to: "2026-12-04" }, covered), null);
});

test("a diferença usa os números já arredondados na tela", () => {
  assert.equal(formatDifference("sleepSeconds", 27000, 26280), "+12 min");
  assert.equal(formatDifference("restingHeartRate", 51.4, 54.6), "−4 bpm");
  assert.equal(formatDifference("wakeBattery", 80.4, 79.6), null);
});

test("a HRV é comparada com a faixa pela média, com os extremos dentro", () => {
  const band = { hrvLowMs: 40, hrvHighMs: 50 };
  assert.deepEqual([39.4, 39.6, 50.4, 50.6].map((average) => hrvPosition(average, band)), ["below", "within", "within", "above"]);
  assert.equal(hrvPosition(45, { hrvLowMs: null, hrvHighMs: null }), null);
});

test("no dia ainda em curso, estresse e mínima e máxima ficam de fora; o repouso fica", () => {
  const partial = settleDay(day("2026-12-21", { stress: 10, minHeartRate: 50, maxHeartRate: 90, restingHeartRate: 55 }), false);
  assert.deepEqual([partial.stress, partial.minHeartRate, partial.maxHeartRate, partial.restingHeartRate], [null, null, null, 55]);
});

test("a tendência tem um ponto por dia, com falha onde não há dado", () => {
  const points = trendSeries([day("2026-12-01", { hrvMs: 40, hrvLowMs: 35, hrvHighMs: 45 }), day("2026-12-03", { hrvMs: 50 })], "hrvMs", { from: "2026-12-01", to: "2026-12-03" });
  assert.deepEqual(points, [
    { date: "2026-12-01", value: 40, average: 40, band: [35, 45] },
    { date: "2026-12-02", value: null, average: null, band: null },
    { date: "2026-12-03", value: 50, average: 45, band: null },
  ]);
});

test("as semanas cortadas pelo período só contam os dias dele", () => {
  const weeks = recoveryWeeks([day("2026-12-14", { stress: 80 }), day("2026-12-16", { stress: 20 }), day("2026-12-21", { stress: 30 })], { from: "2026-12-15", to: "2026-12-21" });
  assert.deepEqual(weeks.map((week) => [week.start, week.averages.stress, week.averages.hrvMs]), [["2026-12-14", 20, null], ["2026-12-21", 30, null]]);
});

test("a Garmin: junta as três consultas, ignora o não medido e a noite sem data", async () => {
  const replies: Record<string, (args: Record<string, unknown>) => unknown> = {
    garmin_get_sleep_summaries: () => ({ results: [{ calendarDate: "2026-12-19", sleepTimeSeconds: 27000, sleepScores: { overall: { value: 80 } } }, { calendarDate: null, sleepTimeSeconds: null }] }),
    garmin_get_hrv_summaries: () => ({ hrvSummaries: [{ calendarDate: "2026-12-19", lastNightAvg: 42, baseline: null }] }),
    garmin_get_daily_summary: ({ date }) =>
      date === "2026-12-19" ? { restingHeartRate: 55, minHeartRate: 50, maxHeartRate: 120, averageStressLevel: -1, bodyBatteryAtWakeTime: 70 } : date === "2026-12-20" ? { includesWellnessData: false, restingHeartRate: 60 } : { no_data: "nada" },
  };
  const garmin = new GarminRecoverySource({ callTool: async (name, args) => replies[name](args) });

  assert.deepEqual(await garmin.days({ from: "2026-12-19", to: "2026-12-21" }), [
    day("2026-12-19", { sleepSeconds: 27000, sleepScore: 80, hrvMs: 42, restingHeartRate: 55, minHeartRate: 50, maxHeartRate: 120, wakeBattery: 70 }),
  ]);
  await assert.rejects(new GarminRecoverySource({ callTool: async () => ({ erro: "x" }) }).days({ from: "2026-12-19", to: "2026-12-19" }));
});

test("a primeira sincronização carrega o histórico; as seguintes, 14 dias; a falha da fonte não grava", async () => {
  const asked: DateRange[] = [];
  let synced: Date | null = null;
  const repository: RecoveryRepository = { lastSyncedAt: async () => synced, saveDays: async (_days, at) => void (synced = at) };
  const source: RecoverySource = { firstDay: async () => "2026-10-01", days: async (range) => (asked.push(range), [day(range.to)]) };
  const unitOfWork = { run: <T>(work: (repository: RecoveryRepository) => Promise<T>) => work(repository) };
  const clock = fixedClock("2026-12-21T12:00:00Z");

  await assert.rejects(new SyncRecoveryUseCase({ ...source, days: async () => Promise.reject(new Error("fora")) }, unitOfWork, clock).execute(), /fora/);
  assert.equal(synced, null);

  const sync = new SyncRecoveryUseCase(source, unitOfWork, clock);
  assert.deepEqual(await sync.execute(), { from: "2026-10-01", to: "2026-12-21", days: 1 });
  await sync.execute();
  assert.deepEqual(asked.map((range) => range.from), ["2026-10-01", "2026-12-08"]);
});
