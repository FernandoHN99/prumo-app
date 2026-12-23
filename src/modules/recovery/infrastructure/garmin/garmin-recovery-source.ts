import { z } from "zod";

import type { RecoverySource } from "@/modules/recovery/application/ports/recovery";
import type { RecoveryDayRecord } from "@/modules/recovery/domain/recovery";
import { addDays, type DateOnly, type DateRange } from "@/modules/training/domain/training";
import { firstActivityDay, listOf, type ToolCaller } from "@/modules/training/infrastructure/garmin/garmin-training-source";

// Adaptador da Garmin (spec 147): junta três consultas por data. O Body Battery ao acordar só existe na consulta de um
// dia, por isso há uma chamada por dia; o sono e a HRV vêm por intervalo.

/** Quantos dias são pedidos ao mesmo tempo. */
const PARALLEL_DAYS = 4;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const number = z.number().nullish();

const daySchema = z.object({
  includesWellnessData: z.boolean().nullish(),
  restingHeartRate: number,
  minHeartRate: number,
  maxHeartRate: number,
  averageStressLevel: number,
  bodyBatteryAtWakeTime: number,
});

const sleepSchema = z.object({
  // Noite sem sono medido vem com a data nula.
  calendarDate: date.nullish(),
  sleepTimeSeconds: number,
  sleepScores: z.object({ overall: z.object({ value: number }).nullish() }).nullish(),
});

const hrvSchema = z.object({
  calendarDate: date,
  lastNightAvg: number,
  baseline: z.object({ balancedLow: number, balancedUpper: number }).nullish(),
});

const hrvResponse = z.union([z.object({ hrvSummaries: z.array(hrvSchema) }), z.object({ no_data: z.unknown() }).transform(() => ({ hrvSummaries: [] }))]);

/** A Garmin usa zero e números negativos para "não medido". */
const measured = (value: number | null | undefined) => (value != null && value > 0 ? Math.round(value) : null);

export class GarminRecoverySource implements RecoverySource {
  constructor(private readonly garmin: ToolCaller) {}

  firstDay() {
    return firstActivityDay(this.garmin);
  }

  async days(range: DateRange): Promise<RecoveryDayRecord[]> {
    const args = { start: range.from, end: range.to };
    const sleep = new Map(listOf(await this.garmin.callTool("garmin_get_sleep_summaries", args)).map((row) => sleepSchema.parse(row)).map((night) => [night.calendarDate, night]));
    const hrv = new Map(hrvResponse.parse(await this.garmin.callTool("garmin_get_hrv_summaries", args)).hrvSummaries.map((row) => [row.calendarDate, row]));
    const wellness = await this.wellness(range);
    const days: RecoveryDayRecord[] = [];

    for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
      const night = sleep.get(day);
      const variability = hrv.get(day);
      const whole = wellness.get(day);
      const low = measured(variability?.baseline?.balancedLow);
      const high = measured(variability?.baseline?.balancedUpper);
      const values = {
        sleepSeconds: measured(night?.sleepTimeSeconds),
        sleepScore: measured(night?.sleepScores?.overall?.value),
        hrvMs: measured(variability?.lastNightAvg),
        hrvLowMs: low !== null && high !== null ? low : null,
        hrvHighMs: low !== null && high !== null ? high : null,
        restingHeartRate: measured(whole?.restingHeartRate),
        minHeartRate: measured(whole?.minHeartRate),
        maxHeartRate: measured(whole?.maxHeartRate),
        stress: measured(whole?.averageStressLevel),
        wakeBattery: measured(whole?.bodyBatteryAtWakeTime),
      };

      if (Object.values(values).some((value) => value !== null)) days.push({ date: day, ...values });
    }

    return days;
  }

  private async wellness(range: DateRange) {
    const dates: DateOnly[] = [];
    for (let day = range.from; day <= range.to; day = addDays(day, 1)) dates.push(day);

    const found = new Map<DateOnly, z.infer<typeof daySchema>>();

    for (let index = 0; index < dates.length; index += PARALLEL_DAYS) {
      const asked = dates.slice(index, index + PARALLEL_DAYS);
      const responses = await Promise.all(asked.map((day) => this.garmin.callTool("garmin_get_daily_summary", { date: day })));

      responses.forEach((response, position) => {
        if (response && typeof response === "object" && "no_data" in response) return;
        const day = daySchema.parse(response);
        if (day.includesWellnessData !== false) found.set(asked[position], day);
      });
    }

    return found;
  }
}
