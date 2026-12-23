import { z } from "zod";

import { runAsUser } from "@/lib/user-db";
import type { ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { getTrainingView } from "@/modules/training/application/get-training-view";
import { isDateOnly } from "@/modules/diet/domain/dates";
import { addDays, CATEGORY_LABELS, coveredRange, plannedKcalOn, summarize, weeklySeries, weekStart, ZONE_NAMES, zoneLimits, zoneShares, zoneTotals } from "@/modules/training/domain/training";

// Treinos (spec 144), só leitura: quem grava é a sincronização com a Garmin. `getTrainingView` confere a área.

const dateInput = z.string().refine(isDateOnly, "data 'AAAA-MM-DD'");

const input = z.strictObject({
  de: dateInput.optional().describe("Primeiro dia, 'AAAA-MM-DD'. Sem ele, 12 semanas antes do fim."),
  ate: dateInput.optional().describe("Último dia, 'AAAA-MM-DD'. Sem ele, hoje em São Paulo."),
});

const whole = (value: number | null) => (value === null ? null : Math.round(value));

const trainingSummary: ToolDefinition = {
  name: "resumo_treinos",
  title: "Treinos: gasto de calorias e treinos",
  description:
    "O mesmo cálculo da tela Treinos: médias do período e, por semana (segunda a domingo), o gasto médio por dia e os treinos por categoria. O gasto do dia vem da Garmin e JÁ INCLUI os treinos: nunca some os dois. Médias de gasto usam só dias completos (hoje fica de fora) e ignoram os dias com repouso implausível, erro do relógio, contados em 'dias_ignorados'. Com a Dieta ligada, 'dieta_kcal_por_dia' é a caloria PLANEJADA do plano vigente nos mesmos dias, não o que foi comido; o saldo é estimativa. 'zonas_cardiacas' é o tempo do período em cada zona, só dos treinos em que o relógio o mediu. Cada treino está em training_activities (consultar_tabela). Exige a área Treinos.",
  schema: input,
  async run(args: z.infer<typeof input>, context) {
    return runAsUser(context.userId, async () => {
      const view = await getTrainingView();
      if (args.de && args.ate && args.de > args.ate) return { payload: { mensagem: "'de' vem depois de 'ate'." } };

      // O pedido é recortado ao que foi lido da Garmin, como na tela.
      const covered = coveredRange(view.days, view.activities, view.syncedOn, view.today);
      const to = args.ate && args.ate < covered.to ? args.ate : covered.to;
      const from = args.de ?? addDays(weekStart(to), -77);
      const range = { from: from < covered.from ? covered.from : from, to };
      if (range.from > range.to) return { payload: { mensagem: "Não há dados de treino nesse período.", dados_de: covered.from, dados_ate: covered.to } };

      const activities = view.activities.filter((activity) => activity.date >= range.from && activity.date <= range.to);
      const summary = summarize(view.days, activities, range);
      const zones = zoneTotals(activities);
      const planned = view.diets ? plannedKcalOn(view.diets) : undefined;

      return {
        payload: {
          periodo: range,
          ultima_sincronizacao: view.lastSync,
          medias: {
            gasto_kcal_por_dia: whole(summary.totalKcalPerDay),
            gasto_ativo_kcal_por_dia: whole(summary.activeKcalPerDay),
            passos_por_dia: whole(summary.stepsPerDay),
            dias_completos: summary.completeDays,
            dias_ignorados: summary.ignoredDays,
            treinos_por_semana: Number((summary.sessions / summary.weeks).toFixed(1)),
          },
          zonas_cardiacas: zones?.map((seconds, index) => ({
            zona: index + 1,
            nome: ZONE_NAMES[index],
            limites: view.zoneFloors ? zoneLimits(view.zoneFloors, index) : null,
            minutos: Math.round(seconds / 60),
            percentual: Math.round(zoneShares(zones)[index] * 100),
          })) ?? null,
          semanas: weeklySeries(view.days, activities, range, planned).map((week) => ({
            segunda: week.start,
            gasto_kcal_por_dia: whole(week.totalKcalPerDay),
            dias_completos: week.completeDays,
            dieta_kcal_por_dia: whole(week.plannedKcalPerDay),
            treinos: week.sessions,
            minutos: Math.round(week.seconds / 60),
            kcal_de_treino: week.kcal,
            por_categoria: Object.fromEntries(
              Object.entries(week.byCategory)
                .filter(([, totals]) => totals.sessions > 0)
                .map(([category, totals]) => [CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS], { treinos: totals.sessions, minutos: Math.round(totals.seconds / 60), kcal: totals.kcal }]),
            ),
          })),
        },
      };
    });
  },
};

export const TRAINING_READ_TOOLS: readonly ToolDefinition[] = [trainingSummary];
