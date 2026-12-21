import { businessToday, currentCompetence, type Competence } from "@/lib/competence";
import { getIncomeDb } from "@/modules/income/application/income-db";
import {
  readOvertimeRules,
  readPayments,
  readRecordedOvertime,
  readSalaries,
  readWorkMonthSummaries,
  readWorkMonths,
  type StoredDay,
} from "@/modules/income/application/overtime-data";
import type { IsoDate } from "@/modules/income/domain/income";
import type { KindHours, WorkMonthForPayment } from "@/modules/income/domain/payslip-hours";
import {
  dayOvertime,
  optionalDayName,
  reconcileOvertime,
  ruleFor,
  type Hours,
  type OvertimeRule,
  type PayslipSalary,
  type WorkMonthView,
} from "@/modules/income/domain/overtime";

export type OvertimeDayView = StoredDay & {
  /** Horas a mais do dia e falta em relação à jornada. */
  extra: Hours;
  shortfall: Hours;
  /** Ponto facultativo ou feriado regional comum nesta data. */
  hint: string | null;
};

export type OvertimeMonthView = WorkMonthView & {
  source: "IMPORT" | "MANUAL";
  sourceName: string | null;
  note: string | null;
  days: OvertimeDayView[];
};

export type OvertimeView = {
  months: OvertimeMonthView[];
  rules: OvertimeRule[];
  /** O salário bruto de cada holerite em Recebimentos, para o formulário calcular os valores. */
  salaries: Record<Competence, PayslipSalary>;
  currentCompetence: Competence;
  today: IsoDate;
  /** As horas extras que a transcrição de cada holerite mostra pagas (spec 129). */
  recorded: Record<Competence, KindHours>;
};

/** "AAAA-MM-DD" no relógio de São Paulo (spec 119), como a competência corrente. */
export function localToday(now = new Date()): IsoDate {
  return businessToday(now);
}

/**
 * Os meses de horas extras já declarados, no que o recebimento precisa para registrar o que pagou
 * (spec 105): só deles se pagam horas. Sem os dias da folha, que o formulário do recebimento não usa.
 */
export async function getWorkMonthsForPayment(now = new Date()): Promise<WorkMonthForPayment[]> {
  // Só a conciliação, sem montar a tela das Horas extras nem ler a tabela de dias (spec 119).
  const prisma = await getIncomeDb();
  const [rules, stored, payments, salaries] = await Promise.all([
    readOvertimeRules(prisma),
    readWorkMonthSummaries(prisma),
    readPayments(prisma),
    readSalaries(prisma),
  ]);
  const { months } = reconcileOvertime({ workMonths: stored, payments, rules, salaries, today: localToday(now) });

  return months.map((month) => ({
    month: month.month,
    payable: month.payable,
    payableByCategory: month.payableByCategory,
    rule: month.rule,
    payments: month.payments.map((payment) => ({ paymentMonth: payment.paymentMonth, lines: payment.lines })),
  }));
}

/** Tudo o que a aba Horas extras mostra: os meses declarados com os pagamentos e a conciliação. */
export async function getOvertimeView(now = new Date()): Promise<OvertimeView> {
  const prisma = await getIncomeDb();
  const [rules, stored, payments, salaries, recorded] = await Promise.all([
    readOvertimeRules(prisma),
    readWorkMonths(prisma),
    readPayments(prisma),
    readSalaries(prisma),
    readRecordedOvertime(prisma),
  ]);
  const today = localToday(now);
  const reconciliation = reconcileOvertime({ workMonths: stored, payments, rules, salaries, today });
  const byMonth = new Map(stored.map((month) => [month.month, month]));

  return {
    months: reconciliation.months.map((view) => {
      const month = byMonth.get(view.month)!;
      const rule = ruleFor(view.month, rules);

      return {
        ...view,
        source: month.source,
        sourceName: month.sourceName,
        note: month.note,
        days: month.days.map((day) => ({ ...day, ...dayOvertime(day, rule.dailyHours), hint: optionalDayName(day.date) })),
      };
    }),
    rules,
    salaries,
    currentCompetence: currentCompetence(now),
    today,
    recorded,
  };
}
