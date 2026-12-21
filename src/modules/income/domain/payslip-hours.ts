import type { Competence } from "@/lib/competence";
import { addCompetenceMonths } from "@/lib/competence";
import type { Cents } from "@/lib/money";
import type { HourKind } from "@/modules/income/domain/income-hours";
import {
  categoryPercent,
  OVERTIME_CATEGORIES,
  OVERTIME_PAY_KINDS,
  PAY_KIND_PERCENT,
  type Hours,
  type OvertimeCategory,
  type OvertimePayKind,
  type OvertimeRule,
  type PaymentLine,
} from "@/modules/income/domain/overtime";
import type { OvertimeLine, PayslipPreview } from "@/modules/income/domain/payslip-document";

// As horas extras que um holerite lido pagou e em que meses de trabalho elas
// entram (spec 101). O holerite não diz de qual mês são as horas: o app só
// sugere (o mês anterior primeiro, depois os mais antigos em aberto) e o usuário
// confere e ajusta na tela antes de gravar. Horas em centésimos.

export type KindHours = Record<OvertimePayKind, Hours>;

export const emptyKindHours = (): KindHours => ({ OVERTIME_50: 0, OVERTIME_75: 0, OVERTIME_100: 0 });

export const kindTotal = (hours: KindHours): Hours => OVERTIME_PAY_KINDS.reduce((sum, kind) => sum + hours[kind], 0);

const KIND_OF_PERCENT: Record<number, OvertimePayKind | undefined> = { 50: "OVERTIME_50", 75: "OVERTIME_75", 100: "OVERTIME_100" };

/** As horas extras de um holerite por adicional, e as linhas cujo adicional não deu para saber. */
export function payslipHoursByKind(lines: readonly OvertimeLine[]): { byKind: KindHours; unknown: OvertimeLine[] } {
  const byKind = emptyKindHours();
  const unknown: OvertimeLine[] = [];

  for (const line of lines) {
    const kind = line.percent === null ? undefined : KIND_OF_PERCENT[line.percent];

    if (kind) {
      byKind[kind] += line.hours;
    } else {
      unknown.push(line);
    }
  }

  return { byKind, unknown };
}

/** "10 h a 50% e 4 h a 75%": as horas do holerite agrupadas por adicional, do menor ao maior. */
export function describeOvertime(lines: readonly OvertimeLine[]): string {
  const { byKind } = payslipHoursByKind(lines);
  const hours = (value: Hours) => `${(value / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} h`;
  return OVERTIME_PAY_KINDS.filter((kind) => byKind[kind] > 0)
    .map((kind) => `${hours(byKind[kind])} a ${PAY_KIND_PERCENT[kind]}%`)
    .join(" e ");
}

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

/** Preferência: das horas mais bem pagas às menos, para as raras ocuparem o lugar certo primeiro. */
const KIND_ORDER: readonly OvertimePayKind[] = ["OVERTIME_100", "OVERTIME_75", "OVERTIME_50"];

/**
 * Sugere em que meses de trabalho entram as horas do holerite `paymentMonth`.
 * Só entram meses anteriores ao do holerite. Ordem: o mês anterior (o esperado)
 * e depois os mais antigos. Passos: (0) um adicional que paga exatamente as horas
 * em aberto do mês esperado vai para ele; (1) cada adicional nos meses que o
 * esperavam; (2) o que sobrar, em qualquer mês com horas em aberto, no
 * adicional que o holerite pagou. O resto fica sem mês (`unassigned`).
 */
export function allocatePayslipHours({
  paymentMonth,
  hours,
  months,
}: {
  paymentMonth: Competence;
  hours: KindHours;
  months: readonly AllocationMonth[];
}): { allocations: Allocation[]; unassigned: KindHours } {
  const expectedMonth = addCompetenceMonths(paymentMonth, -1);
  const candidates = months
    .filter((month) => month.month < paymentMonth)
    .sort((a, b) => (a.month === expectedMonth ? -1 : b.month === expectedMonth ? 1 : a.month.localeCompare(b.month)));
  const remaining: KindHours = { ...hours };
  const given = new Map<Competence, KindHours>(candidates.map((month) => [month.month, emptyKindHours()]));

  const openTotal = (month: AllocationMonth) => Math.max(0, month.payable - kindTotal(month.paid) - kindTotal(given.get(month.month)!));
  const give = (month: AllocationMonth, kind: OvertimePayKind, amount: Hours) => {
    const take = Math.min(amount, remaining[kind], openTotal(month));
    given.get(month.month)![kind] += take;
    remaining[kind] -= take;
  };

  // 0. O holerite pagou exatamente as horas em aberto do mês esperado, em um só adicional.
  const expected = candidates.find((month) => month.month === expectedMonth);
  if (expected && openTotal(expected) > 0) {
    const exact = KIND_ORDER.find((kind) => remaining[kind] === openTotal(expected));
    if (exact) give(expected, exact, remaining[exact]);
  }

  // 1. Cada adicional nos meses que o esperavam.
  for (const kind of KIND_ORDER) {
    for (const month of candidates) {
      give(month, kind, Math.max(0, month.expected[kind] - month.paid[kind] - given.get(month.month)![kind]));
    }
  }

  // 2. O que sobrou, em qualquer mês com horas em aberto, no adicional que o holerite pagou.
  for (const kind of KIND_ORDER) {
    for (const month of candidates) {
      give(month, kind, remaining[kind]);
    }
  }

  return {
    allocations: candidates
      .map((month) => ({ month: month.month, hours: given.get(month.month)! }))
      .filter((allocation) => kindTotal(allocation.hours) > 0)
      .sort((a, b) => a.month.localeCompare(b.month)),
    unassigned: remaining,
  };
}

export type HourRecordInput = { kind: HourKind; hours: Hours; amountCents: Cents };

/** Junta a transcrição de dois holerites do mesmo mês (salário e férias, por exemplo): as extras somam por adicional. */
export function mergeHourRecords(current: readonly HourRecordInput[], added: readonly HourRecordInput[]): HourRecordInput[] {
  const merged = new Map<HourKind, HourRecordInput>(current.map((record) => [record.kind, { ...record }]));

  for (const record of added) {
    const existing = merged.get(record.kind);
    // As horas normais não somam: valem as do primeiro holerite que as trouxe.
    if (!existing) merged.set(record.kind, { ...record });
    else if (record.kind !== "NORMAL") merged.set(record.kind, { ...existing, hours: existing.hours + record.hours, amountCents: existing.amountCents + record.amountCents });
  }

  return [...merged.values()];
}

/**
 * A transcrição das horas do holerite (spec 094): as horas normais e as extras
 * de cada adicional, com o valor da linha sem o DSR. Dá o valor exato da hora normal.
 */
export function payslipHourRecords(hours: PayslipPreview["hours"]): HourRecordInput[] {
  const records: HourRecordInput[] = [];

  if (hours.normal) {
    records.push({ kind: "NORMAL", hours: hours.normal.hours, amountCents: hours.normal.amountCents });
  }

  const byKind = new Map<HourKind, HourRecordInput>();

  for (const line of hours.overtime) {
    const kind = line.percent === null ? undefined : KIND_OF_PERCENT[line.percent];
    if (!kind) continue;
    const entry = byKind.get(kind) ?? { kind, hours: 0, amountCents: 0 };
    entry.hours += line.hours;
    entry.amountCents += line.amountCents;
    byKind.set(kind, entry);
  }

  return [...records, ...OVERTIME_PAY_KINDS.flatMap((kind) => byKind.get(kind) ?? [])];
}
