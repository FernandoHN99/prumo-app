import { z } from "zod";

import { addCompetenceMonths } from "@/lib/competence";
import { centsToDecimal } from "@/lib/money";
import { runAsUser } from "@/lib/user-db";
import { assertModuleAccess } from "@/modules/access/application/module-access";
import { payslipName } from "@/modules/income/domain/income";
import { cents as money } from "@/modules/mcp/application/investment-views";
import { ToolInputError, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { getPensionData } from "@/modules/pension/application/get-pension-summary";
import { pensionYears, PGBL_DEDUCTION_PERCENT, summarizePensionYear } from "@/modules/pension/domain/pension";
import { getProjectionStart } from "@/modules/portfolio/application/get-projection-baseline";
import {
  contributedOf,
  formatDuration,
  simulate,
  startingAssumptions,
  valueOf,
  PROJECTION_DEFAULTS,
  PROJECTION_LIMITS,
  type ScenarioKey,
  type ValueBasis,
} from "@/modules/portfolio/domain/projection";

// Previdência e Projeção (spec 127), só leitura. As duas usam o mesmo cálculo das telas e exigem as mesmas áreas das
// páginas: a Previdência, Investimentos e Previdência; a Projeção, Investimentos. Dinheiro em reais vai como texto
// com duas casas; percentuais e contagens, como número. Argumento desconhecido é recusado: uma premissa ignorada em
// silêncio viraria um número errado na conversa.

// ---------------------------------------------------------------- Previdência

const pensionInput = z.strictObject({
  ano: z.number().int().min(2000).max(2100).optional().describe("Ano-base (ex.: 2026). Sem ele, o ano de hoje em São Paulo."),
});

const pensionSummary: ToolDefinition = {
  name: "resumo_previdencia",
  title: "Previdência: limite do PGBL no ano",
  description: `O mesmo cálculo da tela Previdência: a renda tributável do ano, o limite dedutível no PGBL (${PGBL_DEDUCTION_PERCENT}% dela), o aportado, quanto falta ou passou, e os aportes e holerites que entram na conta. A renda conta no ano em que é RECEBIDA (o holerite de um mês, no mês seguinte; férias, no mês do pagamento, que o app presume dois dias antes do início), então não recalcule somando income_payslips. Soma só os holerites já lançados, sem estimar os que faltam: no ano corrente o limite ainda pode subir. Dinheiro em reais volta como texto com duas casas. Exige Investimentos e Previdência ligadas.`,
  schema: pensionInput,
  async run(args: z.infer<typeof pensionInput>, context) {
    return runAsUser(context.userId, async () => {
      // A tela é de Investimentos (spec 121) e exige as duas áreas; `getPensionData` confere a Previdência.
      await assertModuleAccess("INVESTMENTS");
      const data = await getPensionData();
      const currentYear = Number(data.currentCompetence.slice(0, 4));
      const years = pensionYears(data.contributions, data.periods, currentYear);
      const year = args.ano ?? currentYear;

      if (!years.includes(year)) {
        return { payload: { mensagem: `Não há aporte nem holerite recebido em ${year}. Anos: ${years.join(", ")}.` } };
      }

      const summary = summarizePensionYear(data.contributions, data.periods, year);
      const hasLimit = summary.limitCents > 0;
      const warnings = [
        ...(hasLimit ? [] : [`Sem renda tributável recebida em ${year}: não há limite para calcular.`]),
        ...(summary.missingWindowStart
          ? [`Falta o holerite de ${summary.windowStart}, recebido em janeiro de ${year}: o total de ${year} fica incompleto até ele ser lançado em Renda.`]
          : []),
      ];

      return {
        payload: {
          ano: year,
          anos_disponiveis: years,
          renda_tributavel: centsToDecimal(summary.taxableCents),
          percentual_dedutivel: PGBL_DEDUCTION_PERCENT,
          limite: centsToDecimal(summary.limitCents),
          aportado: centsToDecimal(summary.contributedCents),
          falta_aportar: hasLimit ? centsToDecimal(Math.max(summary.remainingCents, 0)) : null,
          acima_do_limite: hasLimit ? centsToDecimal(Math.max(-summary.remainingCents, 0)) : null,
          uso_do_limite_pct: summary.usagePercent,
          avisos: warnings,
          aportes: summary.contributions.map((row) => ({
            data: row.occurredOn,
            plano: row.assetName,
            instituicao: row.institutionName,
            tipo: row.kind === "OPENING" ? "saldo_inicial" : "aporte",
            valor: centsToDecimal(row.amountCents),
            acumulado: centsToDecimal(row.cumulativeCents),
          })),
          holerites: summary.periods.map((row) => ({
            mes_trabalhado: row.month,
            recebido_em: row.receivedCompetence,
            nome: payslipName(row),
            empresa: row.employer,
            inicio: row.startsOn,
            fim: row.endsOn,
            dias: row.days,
            // O bruto é o do mês cheio; numa linha proporcional, o valor do período é só a parte dos dias.
            bruto: centsToDecimal(row.grossCents),
            proporcional: row.prorated,
            valor_no_periodo: centsToDecimal(row.incomeCents),
            valor_que_conta: centsToDecimal(row.taxableCents),
          })),
        },
      };
    });
  },
};

// ---------------------------------------------------------------- Projeção

const bounded = ({ min, max }: { min: number; max: number }) => z.number().min(min).max(max);

const projectionInput = z.strictObject({
  anos: bounded(PROJECTION_LIMITS.years)
    .int()
    .optional()
    .describe(`"Quanto vou ter": prazo em anos (padrão ${PROJECTION_DEFAULTS.years}). Não use junto com 'meta'.`),
  meta: bounded(PROJECTION_LIMITS.targetBrl)
    .optional()
    .describe("\"Quando chego\": patrimônio desejado em reais; a resposta diz em quanto tempo cada cenário chega nele, comparando na base de 'valores'. Não use junto com 'anos'."),
  aporte_mensal: bounded(PROJECTION_LIMITS.monthlyContribution).optional().describe("Aporte por mês, em reais. Sem ele, o balanço médio de Renda (entradas menos saídas) dos últimos 12 meses completos; sem a área ou sem mês completo, a média do que entrou na carteira."),
  retorno_anual_pct: bounded(PROJECTION_LIMITS.annualReturnPercent).optional().describe("Retorno nominal por ano, em % (10 = 10%). Sem ele, o do histórico."),
  reajuste_anual_do_aporte_pct: bounded(PROJECTION_LIMITS.contributionGrowthPercent)
    .optional()
    .describe(`Quanto o aporte cresce a cada ano, em % (padrão ${PROJECTION_DEFAULTS.contributionGrowthPercent}).`),
  inflacao_anual_pct: bounded(PROJECTION_LIMITS.inflationPercent).optional().describe(`IPCA por ano, em % (padrão ${PROJECTION_DEFAULTS.inflationPercent}).`),
  variacao_dos_cenarios_pp: bounded(PROJECTION_LIMITS.spreadPoints)
    .optional()
    .describe(`Pontos percentuais a menos no cenário pessimista e a mais no otimista (padrão ${PROJECTION_DEFAULTS.spreadPoints}).`),
  valores: z.enum(["nominais", "de_hoje"]).optional().describe("'nominais' (padrão) ou 'de_hoje' (poder de compra de hoje, descontada a inflação)."),
});

const percent = (value: number) => Number(value.toFixed(2));

const wealthProjection: ToolDefinition = {
  name: "projecao_patrimonio",
  title: "Projeção do patrimônio",
  description:
    "O mesmo cálculo da tela Projeção: a partir do patrimônio da última competência, quanto ele pode valer em alguns anos ('anos') ou em quanto tempo chega a um valor ('meta'), em três cenários de retorno e com a tabela ano a ano. Pela meta, cada cenário traz o tempo até ela; patrimônio, rendimento e total aportado são os do cenário base, no mês em que ele chega. Sem argumentos usa as premissas com que a tela abre. É uma estimativa com retorno constante e sem imposto: apresente como tal e diga as premissas usadas. Dinheiro em reais volta como texto com duas casas. Exige Investimentos ligada.",
  schema: projectionInput,
  async run(args: z.infer<typeof projectionInput>, context) {
    if (args.anos !== undefined && args.meta !== undefined) {
      throw new ToolInputError("Use 'anos' (quanto vou ter) ou 'meta' (quando chego), não os dois.");
    }

    return runAsUser(context.userId, async () => {
      const start = await getProjectionStart();

      if (!start) {
        return { payload: { mensagem: "Não há competências na carteira." } };
      }

      const { baseline, startBrl, startMonth } = start;
      const history = startingAssumptions(baseline);
      const assumptions = {
        startBrl,
        monthlyContribution: args.aporte_mensal ?? history.monthlyContribution,
        annualReturnPercent: args.retorno_anual_pct ?? history.annualReturnPercent,
        contributionGrowthPercent: args.reajuste_anual_do_aporte_pct ?? PROJECTION_DEFAULTS.contributionGrowthPercent,
        inflationPercent: args.inflacao_anual_pct ?? PROJECTION_DEFAULTS.inflationPercent,
      };
      const spreadPoints = args.variacao_dos_cenarios_pp ?? PROJECTION_DEFAULTS.spreadPoints;
      const basis: ValueBasis = args.valores === "de_hoje" ? "real" : "nominal";
      const years = args.anos ?? PROJECTION_DEFAULTS.years;
      const result = simulate({ ...assumptions, spreadPoints, basis, goal: args.meta === undefined ? { years } : { targetBrl: args.meta } });
      const monthAt = (months: number) => addCompetenceMonths(startMonth, months);
      const contributed = contributedOf(result.series.base[result.focusMonth], basis);
      const scenario = (key: ScenarioKey) => {
        const value = valueOf(result.series[key][result.focusMonth], basis);
        const months = result.targets?.[key];

        const worth = { patrimonio: money(value), rendimento: money(value - startBrl - contributed) };

        if (months === undefined) {
          return { retorno_anual_pct: percent(result.returns[key]), ...worth };
        }

        // Pela meta, o mês do resultado é o do cenário base: os valores dos outros dois nesse mês não são os de quando
        // eles chegam à meta, então não vão.
        return {
          retorno_anual_pct: percent(result.returns[key]),
          meses_ate_a_meta: months,
          tempo_ate_a_meta: formatDuration(months),
          mes_da_meta: months === null ? null : monthAt(months),
          ...(key === "base" ? worth : {}),
        };
      };
      const usesHistoricalReturn = args.retorno_anual_pct === undefined;
      const warnings = [
        ...(usesHistoricalReturn && baseline.annualReturnPercent === null
          ? [`Histórico curto (${baseline.returnMonths} meses): retorno padrão de ${PROJECTION_DEFAULTS.annualReturnPercent}% ao ano.`]
          : []),
        ...(usesHistoricalReturn && (baseline.annualReturnPercent ?? 0) < 0
          ? ["O retorno histórico é negativo: vale conferir os aportes e retiradas lançados."]
          : []),
        ...(result.targets?.base === null
          ? ["O cenário base não chega à meta em 50 anos: o patrimônio, o rendimento e o total aportado são os do fim desse prazo."]
          : []),
      ];

      return {
        payload: {
          partida: { competencia: startMonth, patrimonio: money(startBrl) },
          historico: {
            retorno_anual_pct: baseline.annualReturnPercent === null ? null : percent(baseline.annualReturnPercent),
            meses_de_retorno: baseline.returnMonths,
            aporte_medio_mensal: money(baseline.averageContributionBrl),
            meses_de_aporte: baseline.contributionMonths,
            fonte_do_aporte: baseline.contributionSource === "income" ? "balanco_de_recebimentos" : "entradas_na_carteira",
          },
          premissas: {
            valores: args.valores ?? "nominais",
            aporte_mensal: money(assumptions.monthlyContribution),
            origem_do_aporte: args.aporte_mensal === undefined ? "historico" : "informado",
            retorno_anual_pct: assumptions.annualReturnPercent,
            origem_do_retorno: !usesHistoricalReturn ? "informado" : baseline.annualReturnPercent === null ? "padrao" : "historico",
            reajuste_anual_do_aporte_pct: assumptions.contributionGrowthPercent,
            inflacao_anual_pct: assumptions.inflationPercent,
            variacao_dos_cenarios_pp: spreadPoints,
          },
          avisos: warnings,
          ...(args.meta === undefined ? { prazo_anos: years } : { meta: money(args.meta) }),
          // O fim do prazo ou o mês em que o cenário base atinge a meta (se ele não atinge, o fim dos 50 anos).
          competencia_do_resultado: monthAt(result.focusMonth),
          total_aportado: money(contributed),
          cenarios: { pessimista: scenario("pessimistic"), base: scenario("base"), otimista: scenario("optimistic") },
          tabela_anual: Array.from({ length: result.months / 12 }, (_, index) => {
            const month = (index + 1) * 12;

            return {
              ano: index + 1,
              competencia: monthAt(month),
              pessimista: money(valueOf(result.series.pessimistic[month], basis)),
              base: money(valueOf(result.series.base[month], basis)),
              otimista: money(valueOf(result.series.optimistic[month], basis)),
              total_aportado: money(contributedOf(result.series.base[month], basis)),
            };
          }),
        },
      };
    });
  },
};

export const PLANNING_READ_TOOLS: readonly ToolDefinition[] = [pensionSummary, wealthProjection];
