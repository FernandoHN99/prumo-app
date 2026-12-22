import { z } from "zod";

import { isCompetence } from "@/lib/competence";
import { centsToDecimal, type Cents } from "@/lib/money";
import { getIncomeLedger } from "@/modules/income/application/get-income-ledger";
import { getOvertimeView, type OvertimeMonthView } from "@/modules/income/application/get-overtime-view";
import { columnValue, savingsRatePercent, summarizeYear, YEAR_COLUMN_KEYS, yearOf, type YearColumnKey } from "@/modules/income/domain/income";
import {
  CATEGORY_LABELS,
  DAY_TYPE_LABELS,
  OVERTIME_CATEGORIES,
  STATUS_LABELS,
  summarizeOvertime,
  TIMING_LABELS,
  type Hours,
  type OvertimeCategory,
} from "@/modules/income/domain/overtime";
import { unassignedPayslipHours } from "@/modules/income/domain/payslip-hours";
import { ToolInputError, type ToolDefinition } from "@/modules/mcp/application/tool-kit";
import { asOwner } from "@/modules/mcp/application/write-kit";

// Leituras de Renda e das horas extras (spec 148): os mesmos cálculos das duas telas. A concessão da área é conferida
// por `getIncomeLedger` e `getOvertimeView`. Dinheiro em reais vai como texto com duas casas; horas, como número (9.5 = 9h30).

const yearInput = z.number().int().min(2000).max(2100).optional();
const moneyOrNull = (cents: Cents | null) => (cents === null ? null : centsToDecimal(cents));
const hours = (value: Hours) => value / 100;

// ---------------------------------------------------------------- Renda

const incomeInput = z.strictObject({ ano: yearInput.describe("Ano (ex.: 2026). Sem ele, o ano de hoje em São Paulo.") });

const COLUMN_NAMES: Record<YearColumnKey, string> = {
  gross: "bruto",
  net: "liquido_dos_holerites",
  mealVoucher: "va_vr_recebido",
  other: "outras_entradas",
  income: "entradas",
  card: "gasto_cartao",
  pix: "gasto_pix",
  mealVoucherSpend: "gasto_va_vr",
  spend: "saidas",
  balance: "balanco",
};

const incomeSummary: ToolDefinition = {
  name: "resumo_renda",
  title: "Renda: entradas, saídas e balanço do ano",
  description:
    "O mesmo cálculo da tela Renda para um ano: entradas (líquido dos holerites, VA/VR e outras), saídas (cartão, Pix e VA/VR), balanço e taxa de poupança, no total e mês a mês, com a média de cada coluna. A média de uma coluna usa só os meses em que ela foi lançada ('meses'). Vale o mês trabalhado; para a renda do limite do PGBL, que conta quando é recebida, use resumo_previdencia. null é campo não lançado, diferente de zero. Dinheiro em reais volta como texto com duas casas. Exige a área Renda.",
  schema: incomeInput,
  async run(args: z.infer<typeof incomeInput>, context) {
    const ledger = await asOwner(context, () => getIncomeLedger());
    const year = args.ano ?? yearOf(ledger.currentCompetence);
    const summary = summarizeYear(ledger.months, year);
    const years = [...new Set(ledger.months.map((month) => yearOf(month.month)))].sort((a, b) => b - a);

    if (summary.months.length === 0) {
      return { payload: { mensagem: years.length === 0 ? "Nenhum mês lançado em Renda." : `Não há mês lançado em ${year}. Anos: ${years.join(", ")}.` } };
    }

    return {
      payload: {
        ano: year,
        anos_disponiveis: years,
        meses_lancados: summary.launched,
        totais: {
          entradas: centsToDecimal(summary.totals.incomeCents),
          saidas: centsToDecimal(summary.totals.spendCents),
          balanco: centsToDecimal(summary.totals.balanceCents),
          bruto: centsToDecimal(summary.totals.grossCents),
          bruto_tributavel: centsToDecimal(summary.totals.taxableGrossCents),
          taxa_de_poupanca_pct: savingsRatePercent(summary.totals.incomeCents, summary.totals.balanceCents),
        },
        colunas: Object.fromEntries(
          Object.entries(summary.columns).map(([key, column]) => [
            COLUMN_NAMES[key as YearColumnKey],
            { total: centsToDecimal(column.totalCents), media: column.months > 0 ? centsToDecimal(column.averageCents) : null, meses: column.months },
          ]),
        ),
        meses: summary.months.map((month) => ({
          id: month.id,
          competencia: month.month,
          ...Object.fromEntries(YEAR_COLUMN_KEYS.map((key) => [COLUMN_NAMES[key], moneyOrNull(columnValue(month, key))])),
          pdfs_anexados: month.documents.length,
        })),
      },
    };
  },
};

// ---------------------------------------------------------------- Horas extras

const overtimeInput = z
  .strictObject({
    ano: yearInput.describe("Ano de trabalho. Sem ele, o mais recente com horas lançadas, como na tela."),
    mes: z.string().refine(isCompetence, "competência 'AAAA-MM'").optional().describe("Um mês de trabalho 'AAAA-MM', com os dias da folha. Não use junto com 'ano'."),
  })
  .refine((value) => value.ano === undefined || value.mes === undefined, "Use 'ano' ou 'mes', não os dois.");

const byCategory = (totals: Record<OvertimeCategory, Hours>) =>
  Object.fromEntries(OVERTIME_CATEGORIES.filter((category) => totals[category] > 0).map((category) => [CATEGORY_LABELS[category], hours(totals[category])]));

function monthForMcp(month: OvertimeMonthView) {
  return {
    id: month.id,
    mes_de_trabalho: month.month,
    periodo: { inicio: month.startsOn, fim: month.endsOn },
    origem: month.source === "IMPORT" ? "folha importada" : "declarado à mão",
    situacao: STATUS_LABELS[month.status],
    horas_lancadas: hours(month.worked),
    por_tipo: byCategory(month.totals),
    horas_compensadas: hours(month.compensated),
    horas_a_pagar: hours(month.payable),
    horas_pagas: hours(month.paid),
    horas_em_aberto: hours(month.open),
    horas_pagas_a_mais: hours(month.overpaid),
    holerite_esperado: month.dueMonth,
    prazo: month.deadline,
    valor_estimado: moneyOrNull(month.estimatedCents),
    valor_em_aberto: moneyOrNull(month.openValueCents),
    valor_pago: moneyOrNull(month.receivedCents),
    dsr: centsToDecimal(month.dsrCents),
    pagamentos: month.payments.map((payment) => ({
      holerite: payment.paymentMonth,
      horas: hours(payment.hours),
      prazo: TIMING_LABELS[payment.timing],
      valor: moneyOrNull(payment.amountCents),
      dsr: moneyOrNull(payment.dsrCents),
    })),
    nota: month.note,
  };
}

const overtimeSummary: ToolDefinition = {
  name: "resumo_horas_extras",
  title: "Horas extras: lançadas, pagas e em aberto",
  description:
    "O mesmo cálculo da tela Horas extras: por mês de trabalho, as horas lançadas, as pagas, as em aberto, a situação (Pago, Pago com atraso, Pago em parte, Não pago, A vencer) e o holerite em que deveriam ser pagas (o do mês seguinte), com o resumo do ano. Os valores em reais são ESTIMATIVAS pela hora normal do holerite e pelos adicionais da regra; null no mês quando não há salário para estimar ou, em 'valor_em_aberto', quando não há horas a pagar. Os valores do 'resumo' somam só os meses com estimativa; 'meses_sem_estimativa' diz quantos ficaram de fora. Horas em número decimal (9.5 = 9h30). Com 'mes', traz também os dias da folha, com o id de cada um para corrigir_dias_folha. 'pagas_sem_mes_de_trabalho' são horas que um holerite pagou e ninguém distribuiu. Exige a área Renda.",
  schema: overtimeInput,
  async run(args: z.infer<typeof overtimeInput>, context) {
    const view = await asOwner(context, () => getOvertimeView());
    const years = [...new Set(view.months.map((month) => yearOf(month.month)))].sort((a, b) => b - a);

    if (args.mes !== undefined) {
      const month = view.months.find((entry) => entry.month === args.mes);

      if (!month) {
        throw new ToolInputError(`Não há horas extras lançadas em ${args.mes}.`);
      }

      return {
        payload: {
          ...monthForMcp(month),
          dias_da_folha: month.days.map((day) => ({
            id: day.id,
            data: day.date,
            horas: hours(day.hours),
            tipo: day.dayType,
            tipo_nome: DAY_TYPE_LABELS[day.dayType],
            tipo_escolhido_a_mao: day.manualType,
            horas_extras: hours(day.extra),
            horas_abaixo_da_jornada: hours(day.shortfall),
            ...(day.hint ? { observacao: day.hint } : {}),
          })),
        },
      };
    }

    const year = args.ano ?? years[0];
    const months = view.months.filter((month) => yearOf(month.month) === year);

    if (months.length === 0) {
      return { payload: { mensagem: years.length === 0 ? "Nenhuma hora extra lançada." : `Não há horas extras em ${year}. Anos: ${years.join(", ")}.` } };
    }

    const summary = summarizeOvertime(months);

    return {
      payload: {
        ano: year,
        anos_disponiveis: years,
        resumo: {
          meses_sem_estimativa: months.filter((month) => month.estimatedCents === null).length,
          horas_lancadas: hours(summary.worked),
          valor_estimado: centsToDecimal(summary.estimatedCents),
          horas_pagas: hours(summary.paid),
          valor_pago: centsToDecimal(summary.receivedCents),
          dsr: centsToDecimal(summary.dsrCents),
          horas_vencidas: hours(summary.overdue),
          valor_vencido: centsToDecimal(summary.overdueValueCents),
          meses_vencidos: summary.overdueMonths,
          horas_a_vencer: hours(summary.awaiting),
          valor_a_vencer: centsToDecimal(summary.awaitingValueCents),
          proximo_holerite: summary.nextDue,
          horas_vencidas_em_outros_anos: hours(summarizeOvertime(view.months.filter((month) => yearOf(month.month) !== year)).overdue),
        },
        pagas_sem_mes_de_trabalho: unassignedPayslipHours(view.recorded, view.months).map((item) => ({
          holerite: item.paymentMonth,
          horas: hours(item.total),
          por_adicional: { "50%": hours(item.byKind.OVERTIME_50), "75%": hours(item.byKind.OVERTIME_75), "100%": hours(item.byKind.OVERTIME_100) },
        })),
        meses: months.map(monthForMcp),
      },
    };
  },
};

export const INCOME_READ_TOOLS: readonly ToolDefinition[] = [incomeSummary, overtimeSummary];
