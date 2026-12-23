import { z } from "zod";

import { runAsUser } from "@/lib/user-db";
import { isDateOnly } from "@/modules/diet/domain/dates";
import type { ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { getRecoveryView } from "@/modules/recovery/application/get-recovery-view";
import { hrvPosition, latestValue, periodSummary, RECOVERY_METRICS, recoveryWeeks, type RecoveryMetric } from "@/modules/recovery/domain/recovery";
import { addDays, weekStart } from "@/modules/training/domain/training";

// Recuperação (spec 147), só leitura: quem grava é a sincronização com a Garmin. `getRecoveryView` confere a área.

const dateInput = z.string().refine(isDateOnly, "data 'AAAA-MM-DD'");

const input = z.strictObject({
  de: dateInput.optional().describe("Primeiro dia, 'AAAA-MM-DD'. Sem ele, 12 semanas antes do fim."),
  ate: dateInput.optional().describe("Último dia, 'AAAA-MM-DD'. Sem ele, o da última sincronização."),
});

const NAMES: Record<RecoveryMetric, string> = {
  sleepSeconds: "sono_horas",
  hrvMs: "hrv_ms",
  restingHeartRate: "fc_repouso_bpm",
  wakeBattery: "body_battery_ao_acordar",
  stress: "estresse",
};

const shown = (metric: RecoveryMetric, value: number | null) => (value === null ? null : Number((metric === "sleepSeconds" ? value / 3600 : value).toFixed(1)));

const recoverySummary: ToolDefinition = {
  name: "resumo_recuperacao",
  title: "Recuperação: sono, HRV, repouso, Body Battery e estresse",
  description:
    "O mesmo cálculo da tela Recuperação: a média de cada métrica no período, com a do período anterior de mesmo tamanho (nula quando os dados não o cobrem inteiro), o menor e o maior valor; o último valor com a média dos 7 dias que terminam nele; e as médias por semana (segunda a domingo). Vem da Garmin; o sono e a HRV são da noite que terminou na data. 'hrv_posicao' compara a média de 7 dias com a faixa normal do usuário. Estresse só de dias completos. Os dias um a um estão em recovery_days (consultar_tabela). São números do relógio, não diagnóstico: não dê orientação clínica. Exige a área Recuperação.",
  schema: input,
  async run(args: z.infer<typeof input>, context) {
    return runAsUser(context.userId, async () => {
      const { days, covered, lastSync } = await getRecoveryView();
      if (args.de && args.ate && args.de > args.ate) return { payload: { mensagem: "'de' vem depois de 'ate'." } };
      if (!lastSync) return { payload: { mensagem: "Ainda não há dados de recuperação sincronizados." } };

      const to = args.ate && args.ate < covered.to ? args.ate : covered.to;
      const from = args.de ?? addDays(weekStart(to), -77);
      const range = { from: from < covered.from ? covered.from : from, to };
      if (range.from > range.to) return { payload: { mensagem: "Não há dados de recuperação nesse período.", dados_de: covered.from, dados_ate: covered.to } };

      const latest = RECOVERY_METRICS.flatMap((metric) => {
        const found = latestValue(days, metric, range);
        if (!found) return [];
        return [
          [
            NAMES[metric],
            {
              data: found.day.date,
              valor: shown(metric, found.value),
              media_7_dias: shown(metric, found.average),
              ...(metric === "sleepSeconds" ? { nota: found.day.sleepScore } : {}),
              ...(metric === "hrvMs" ? { faixa_normal_ms: found.day.hrvLowMs === null ? null : [found.day.hrvLowMs, found.day.hrvHighMs], hrv_posicao: positionLabel(found.average, found.day) } : {}),
            },
          ] as const,
        ];
      });

      const averages = RECOVERY_METRICS.flatMap((metric) => {
        const summary = periodSummary(days, metric, range, covered);
        if (!summary) return [];
        return [
          [
            NAMES[metric],
            { media: shown(metric, summary.average), media_periodo_anterior: shown(metric, summary.previous), menor: shown(metric, summary.min), maior: shown(metric, summary.max), dias_com_dado: summary.days },
          ] as const,
        ];
      });

      return {
        payload: {
          periodo: range,
          ultima_sincronizacao: lastSync,
          medias_do_periodo: Object.fromEntries(averages),
          ultimo_valor: Object.fromEntries(latest),
          semanas: recoveryWeeks(days, range).map(({ start, averages }) => ({
            segunda: start,
            ...Object.fromEntries(RECOVERY_METRICS.map((metric) => [NAMES[metric], shown(metric, averages[metric])])),
          })),
        },
      };
    });
  },
};

function positionLabel(average: number, day: Parameters<typeof hrvPosition>[1]) {
  const position = hrvPosition(average, day);
  return position && { below: "abaixo da faixa", within: "na faixa", above: "acima da faixa" }[position];
}

export const RECOVERY_READ_TOOLS: readonly ToolDefinition[] = [recoverySummary];
