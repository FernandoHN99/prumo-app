import { z } from "zod";

import type { SourceActivity, SourceDay, TrainingSource } from "@/modules/training/application/ports/training";
import type { DateOnly, DateRange } from "@/modules/training/domain/training";

// Adaptador da Garmin (spec 144): traduz as respostas do MCP `garmin` para a porta. Só este arquivo conhece os nomes
// das ferramentas e dos campos dela; uma resposta fora do formato interrompe a sincronização antes de gravar.

export type ToolCaller = { callTool(name: string, args: Record<string, unknown>): Promise<unknown> };

const PAGE = 100;

const optionalNumber = z.number().nullish();
const whole = (value: number | null | undefined) => (value == null ? null : Math.round(value));

const activitySchema = z.object({
  activityId: z.number().int(),
  activityName: z.string().nullish(),
  startTimeLocal: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/),
  startTimeGMT: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/),
  activityType: z.object({ typeKey: z.string() }),
  duration: z.number(),
  distance: optionalNumber,
  calories: optionalNumber,
  averageHR: optionalNumber,
  maxHR: optionalNumber,
});

const daySchema = z.object({
  calendarDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  includesWellnessData: z.boolean().optional(),
  calories: z.object({ burnedResting: optionalNumber, burnedActive: optionalNumber, burnedTotal: optionalNumber }).optional(),
  movement: z.object({ steps: z.object({ value: optionalNumber }).optional() }).optional(),
});

/** As listas vêm como `{ results }` ou `{ data }`; `{ no_data }` é uma lista vazia. Qualquer outra coisa é erro. */
function listOf(response: unknown): unknown[] {
  if (response && typeof response === "object") {
    const record = response as Record<string, unknown>;
    if (Array.isArray(record.results)) return record.results;
    if (Array.isArray(record.data)) return record.data;
    if ("no_data" in record) return [];
  }

  throw new Error("A Garmin respondeu num formato que o app não conhece.");
}

export class GarminTrainingSource implements TrainingSource {
  constructor(private readonly garmin: ToolCaller) {}

  async firstActivityDay(): Promise<DateOnly | null> {
    const [first] = listOf(await this.garmin.callTool("garmin_search_activities", { limit: 1, sort_order: "asc" }));
    return first ? activitySchema.parse(first).startTimeLocal.slice(0, 10) : null;
  }

  async days({ from, to }: DateRange): Promise<SourceDay[]> {
    const rows = listOf(await this.garmin.callTool("garmin_get_daily_summaries", { start: from, end: to }));

    return rows.flatMap((row) => {
      const day = daySchema.parse(row);
      const total = day.calories?.burnedTotal;

      // Sem dados do relógio, o dia não vira um gasto baixo de mentira.
      if (day.includesWellnessData === false || !total) return [];

      return {
        date: day.calendarDate,
        totalKcal: Math.round(total),
        activeKcal: Math.round(day.calories?.burnedActive ?? 0),
        restingKcal: Math.round(day.calories?.burnedResting ?? 0),
        steps: whole(day.movement?.steps?.value),
      };
    });
  }

  async activities({ from, to }: DateRange): Promise<SourceActivity[]> {
    const activities: SourceActivity[] = [];

    for (let offset = 0; ; offset += PAGE) {
      const response = await this.garmin.callTool("garmin_search_activities", { start: from, end: to, limit: PAGE, offset });

      // Uma busca sem atividades vem como `{ results: [] }`. `no_data` é corpo vazio da Garmin: seguir apagaria os treinos.
      if (response && typeof response === "object" && "no_data" in response) throw new Error("A Garmin devolveu uma resposta vazia para os treinos.");

      const page = listOf(response);

      for (const row of page) {
        const activity = activitySchema.parse(row);

        activities.push({
          externalId: String(activity.activityId),
          typeKey: activity.activityType.typeKey,
          name: activity.activityName?.trim() || activity.activityType.typeKey,
          startedAt: new Date(`${activity.startTimeGMT.replace(" ", "T")}Z`),
          date: activity.startTimeLocal.slice(0, 10),
          durationSeconds: Math.round(activity.duration),
          distanceMeters: activity.distance ? Math.round(activity.distance) : null,
          kcal: whole(activity.calories),
          avgHeartRate: whole(activity.averageHR),
          maxHeartRate: whole(activity.maxHR),
        });
      }

      if (page.length < PAGE) return activities;
    }
  }
}
