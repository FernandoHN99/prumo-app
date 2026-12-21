import { formatCompetenceLong, type Competence } from "@/lib/competence";
import { isIsoDate, type IsoDate } from "@/modules/income/domain/income";
import { IncomeEditError } from "@/modules/income/domain/income-edit-rules";
import { MAX_MONTH_OVERTIME, MAX_PERCENT, OVERTIME_CATEGORIES, type DayType, type Hours, type OvertimeCategory, type PaymentLine } from "@/modules/income/domain/overtime";

// Regras puras da gravação das horas extras (spec 098): período da folha, horas, pagamentos e versões da regra.

/** O período da folha: até 45 dias, terminando no mês da competência. */
export function periodProblem(month: Competence, startsOn: IsoDate, endsOn: IsoDate) {
  if (!isIsoDate(startsOn) || !isIsoDate(endsOn)) return "Informe o início e o fim do período.";
  if (startsOn > endsOn) return "O período começa depois de terminar.";
  if ((Date.parse(endsOn) - Date.parse(startsOn)) / 86_400_000 >= 45) return "O período vai até 45 dias.";
  if (endsOn.slice(0, 7) !== month) return `O período termina no mês da competência (${formatCompetenceLong(month)}).`;
  return null;
}

export const noteOf = (note: string | null) => note?.trim().replace(/\s+/g, " ").slice(0, 500) || null;


export const takenMessage = (month: Competence) => `${formatCompetenceLong(month)} já tem horas extras. Abra o mês na tabela para editar.`;

export type PaymentInput = {
  /** O pagamento já registrado que o formulário corrige; ausente no novo. */
  id?: string;
  paymentMonth: Competence;
  lines: PaymentLine[];
  note: string | null;
};

export type EntryInput = {
  /** O mês aberto na tabela; ausente ao declarar um mês novo. */
  id?: string;
  /** Id do mês novo, escolhido pelo navegador: repetir o pedido não duplica. */
  requestId: string;
  /** A folha anexada neste formulário já foi gravada pela importação: o mês dela é este. */
  attached: boolean;
  month: Competence;
  startsOn: IsoDate;
  endsOn: IsoDate;
  /** As horas a mais por faixa, como estão no formulário. */
  totals: Record<OvertimeCategory, Hours>;
  compensated: Hours;
  note: string | null;
  /** Dias da folha cujo tipo o usuário trocou no formulário. */
  dayTypes: { dayId: string; dayType: DayType }[];
  /**
   * Todos os pagamentos do mês: os que ficam de fora são excluídos. Ausente, os pagamentos ficam como estão
   * (desde a spec 105 o pagamento é registrado no recebimento, e a declaração das horas não o toca).
   */
  payments?: PaymentInput[];
};

export function assertOvertimeEntry(input: EntryInput) {
  const problem = periodProblem(input.month, input.startsOn, input.endsOn);
  if (problem) throw new IncomeEditError(problem);

  for (const value of OVERTIME_CATEGORIES.map((category) => input.totals[category])) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_MONTH_OVERTIME) throw new IncomeEditError("As horas do mês vão de 0 a 744.");
  }

  if (!Number.isInteger(input.compensated) || input.compensated < 0) throw new IncomeEditError("As horas compensadas não podem ser negativas.");

  const payments = input.payments ?? [];
  const months = payments.map((payment) => payment.paymentMonth);
  if (new Set(months).size !== months.length) throw new IncomeEditError("Cada holerite entra uma vez nos pagamentos do mês.");

  for (const payment of payments) {
    const kinds = payment.lines.map((line) => line.kind);
    if (new Set(kinds).size !== kinds.length) throw new IncomeEditError("Cada adicional entra uma vez no pagamento.");
    for (const line of payment.lines) {
      if (!Number.isInteger(line.hours) || line.hours < 0 || line.hours > MAX_MONTH_OVERTIME) throw new IncomeEditError("As horas pagas vão de 0 a 744.");
    }
  }
}

export const sameTotals = (a: Record<OvertimeCategory, Hours>, b: Record<OvertimeCategory, Hours>) => OVERTIME_CATEGORIES.every((category) => a[category] === b[category]);

export type RuleInput = {
  effectiveFrom: Competence;
  dailyHours: Hours;
  weekdayPercent: number;
  weekdayBeyondPercent: number;
  saturdayPercent: number;
  sundayPercent: number;
  holidayPercent: number;
  usualDailyLimit: Hours | null;
  exceptionalDailyLimit: Hours | null;
  netShortfall: boolean;
  note: string | null;
};

export function ruleProblem(rules: readonly RuleInput[]) {
  const months = rules.map((rule) => rule.effectiveFrom);
  if (new Set(months).size !== months.length) return "Duas versões da regra começam no mesmo mês.";

  for (const rule of rules) {
    const percents = [rule.weekdayPercent, rule.weekdayBeyondPercent, rule.saturdayPercent, rule.sundayPercent, rule.holidayPercent];
    if (percents.some((value) => !Number.isInteger(value) || value < 0 || value > MAX_PERCENT)) return "Os adicionais vão de 0% a 300%.";
    if (rule.dailyHours < 100 || rule.dailyHours > 1200) return "A jornada vai de 1 a 12 horas por dia.";
    for (const limit of [rule.usualDailyLimit, rule.exceptionalDailyLimit]) {
      if (limit !== null && (limit < 0 || limit > 1600)) return "Os limites diários vão de 0 a 16 horas.";
    }
    if (rule.usualDailyLimit !== null && rule.exceptionalDailyLimit !== null && rule.exceptionalDailyLimit < rule.usualDailyLimit) {
      return "O limite excepcional não pode ficar abaixo do habitual.";
    }
  }

  return null;
}

