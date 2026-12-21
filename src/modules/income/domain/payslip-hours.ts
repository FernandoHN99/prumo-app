import type { Competence } from "@/lib/competence";
import type { Cents } from "@/lib/money";
import type { HourKind } from "@/modules/income/domain/income-hours";
import {
  categoryPercent,
  OVERTIME_CATEGORIES,
  OVERTIME_PAY_KINDS,
  type Hours,
  type OvertimeCategory,
  type OvertimePayKind,
  type OvertimeRule,
  type PaymentLine,
} from "@/modules/income/domain/overtime";

// As horas extras que um holerite pagou e em que meses de trabalho elas entram (specs 101 e 105). O holerite não diz de
// qual mês são as horas: o usuário decide na tela antes de gravar. Horas em centésimos.

export type KindHours = Record<OvertimePayKind, Hours>;

export const emptyKindHours = (): KindHours => ({ OVERTIME_50: 0, OVERTIME_75: 0, OVERTIME_100: 0 });

export const kindTotal = (hours: KindHours): Hours => OVERTIME_PAY_KINDS.reduce((sum, kind) => sum + hours[kind], 0);

const KIND_OF_PERCENT: Record<number, OvertimePayKind | undefined> = { 50: "OVERTIME_50", 75: "OVERTIME_75", 100: "OVERTIME_100" };

/** As horas a pagar de um mês por adicional, pela regra dele. Faixas com outro percentual contam só no total. */
export function expectedByKind(payableByCategory: Record<OvertimeCategory, Hours>, rule: OvertimeRule): KindHours {
  const expected = emptyKindHours();

  for (const category of OVERTIME_CATEGORIES) {
    const kind = KIND_OF_PERCENT[categoryPercent(rule, category)];
    if (kind) expected[kind] += payableByCategory[category];
  }

  return expected;
}

/** Um mês de trabalho que ainda pode receber horas de um holerite. */
export type AllocationMonth = {
  month: Competence;
  /** O que a regra manda pagar, por adicional. */
  expected: KindHours;
  /** O que outros holerites já pagaram, por adicional. */
  paid: KindHours;
  /** O total a pagar do mês (todas as faixas). */
  payable: Hours;
};

export type Allocation = { month: Competence; hours: KindHours };

/**
 * Um mês de trabalho declarado, com o que o recebimento precisa saber dele para registrar o pagamento
 * (spec 105). Só meses declarados entram: não dá para registrar horas pagas de um mês sem declaração.
 */
export type WorkMonthForPayment = {
  month: Competence;
  payable: Hours;
  payableByCategory: Record<OvertimeCategory, Hours>;
  rule: OvertimeRule;
  payments: { paymentMonth: Competence; lines: PaymentLine[] }[];
};

const sumKinds = (lines: readonly PaymentLine[]): KindHours => {
  const total = emptyKindHours();
  for (const line of lines) total[line.kind] += line.hours;
  return total;
};

/**
 * Os meses de trabalho que podem receber horas do recebimento `paymentMonth`: os declarados até esse mês,
 * com o que outros recebimentos já pagaram de cada um.
 */
export function paymentCandidates(workMonths: readonly WorkMonthForPayment[], paymentMonth: Competence): AllocationMonth[] {
  return workMonths
    .filter((month) => month.month <= paymentMonth)
    .map((month) => ({
      month: month.month,
      expected: expectedByKind(month.payableByCategory, month.rule),
      paid: sumKinds(month.payments.filter((payment) => payment.paymentMonth !== paymentMonth).flatMap((payment) => payment.lines)),
      payable: month.payable,
    }));
}

/** O que o recebimento `paymentMonth` já tem registrado, por mês de trabalho. */
export function registeredPayments(workMonths: readonly WorkMonthForPayment[], paymentMonth: Competence): Map<Competence, KindHours> {
  const registered = new Map<Competence, KindHours>();

  for (const month of workMonths) {
    const own = month.payments.filter((payment) => payment.paymentMonth === paymentMonth);
    if (own.length > 0) registered.set(month.month, sumKinds(own.flatMap((payment) => payment.lines)));
  }

  return registered;
}

export type UnassignedHours = { paymentMonth: Competence; byKind: KindHours; total: Hours };

/**
 * O que cada holerite pagou (a transcrição dele) e não está em mês de trabalho nenhum, do mais recente ao mais
 * antigo (spec 129). Só holerites depois do primeiro mês com horas lançadas: o dele paga o mês anterior, que é
 * histórico, como os mais antigos.
 */
export function unassignedPayslipHours(
  recorded: Readonly<Record<Competence, KindHours>>,
  workMonths: readonly Pick<WorkMonthForPayment, "month" | "payments">[],
): UnassignedHours[] {
  const first = workMonths.map((month) => month.month).sort()[0];
  if (!first) return [];

  return Object.entries(recorded)
    .filter(([paymentMonth]) => paymentMonth > first)
    .map(([paymentMonth, paid]) => {
      const allocated = sumKinds(workMonths.flatMap((month) => month.payments.filter((payment) => payment.paymentMonth === paymentMonth).flatMap((payment) => payment.lines)));
      const byKind = emptyKindHours();
      for (const kind of OVERTIME_PAY_KINDS) byKind[kind] = Math.max(0, paid[kind] - allocated[kind]);
      return { paymentMonth, byKind, total: kindTotal(byKind) };
    })
    .filter((item) => item.total > 0)
    .sort((a, b) => b.paymentMonth.localeCompare(a.paymentMonth));
}

export type HourRecordInput = { kind: HourKind; hours: Hours; amountCents: Cents };
