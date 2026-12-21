import type { Prisma } from "@/generated/prisma/client";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { competenceDate, competenceOf } from "@/lib/competence";
import { centsToDecimal, decimalToCents } from "@/lib/money";
import { OvertimeMonth, type OvertimeSource } from "@/modules/income/domain/entities/overtime-month";
import { OvertimePayment } from "@/modules/income/domain/entities/overtime-payment";
import type { RuleInput } from "@/modules/income/domain/overtime-edit-rules";

// Tradução entre as linhas de `overtime_months`/`overtime_payments` e o agregado (spec 142, F7): competência ↔ dia 1,
// data ISO ↔ `Date`, centésimos de hora ↔ decimal.

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

export const OVERTIME_MONTH_INCLUDE = {
  payments: { orderBy: [{ paymentMonth: "asc" as const }, { createdAt: "asc" as const }] },
} satisfies Prisma.OvertimeMonthInclude;

type MonthRow = Prisma.OvertimeMonthGetPayload<{ include: typeof OVERTIME_MONTH_INCLUDE }>;
type PaymentRow = MonthRow["payments"][number];

export const OvertimeMonthMapper = {
  toDomain(row: MonthRow) {
    return OvertimeMonth.create(
      {
        month: competenceOf(row.month),
        startsOn: isoDate(row.startsOn),
        endsOn: isoDate(row.endsOn),
        source: row.source as OvertimeSource,
        totals: {
          weekday: decimalToCents(row.weekdayHours),
          weekdayBeyond: decimalToCents(row.weekdayBeyondHours),
          saturday: decimalToCents(row.saturdayHours),
          sunday: decimalToCents(row.sundayHours),
          holiday: decimalToCents(row.holidayHours),
          shortfall: decimalToCents(row.shortfallHours),
        },
        compensated: decimalToCents(row.compensatedHours),
        note: row.note,
        payments: row.payments.map(OvertimePaymentMapper.toDomain),
      },
      new UniqueEntityId(row.id),
    );
  },

  /** Só o que o agregado controla: origem e avisos da importação ficam como estão. */
  toPrisma(month: OvertimeMonth) {
    const { totals } = month;

    return {
      month: competenceDate(month.month),
      startsOn: day(month.startsOn),
      endsOn: day(month.endsOn),
      source: month.source,
      weekdayHours: centsToDecimal(totals.weekday),
      weekdayBeyondHours: centsToDecimal(totals.weekdayBeyond),
      saturdayHours: centsToDecimal(totals.saturday),
      sundayHours: centsToDecimal(totals.sunday),
      holidayHours: centsToDecimal(totals.holiday),
      shortfallHours: centsToDecimal(totals.shortfall),
      compensatedHours: centsToDecimal(month.compensated),
      note: month.note,
    };
  },
};

export const OvertimePaymentMapper = {
  toDomain(row: PaymentRow) {
    return OvertimePayment.create(
      {
        paymentMonth: competenceOf(row.paymentMonth),
        hours: { OVERTIME_50: decimalToCents(row.hours50), OVERTIME_75: decimalToCents(row.hours75), OVERTIME_100: decimalToCents(row.hours100) },
        note: row.note,
        createdAt: row.createdAt,
      },
      new UniqueEntityId(row.id),
    );
  },

  toPrisma(payment: OvertimePayment) {
    return {
      id: payment.id.toString(),
      paymentMonth: competenceDate(payment.paymentMonth),
      hours50: centsToDecimal(payment.hours.OVERTIME_50),
      hours75: centsToDecimal(payment.hours.OVERTIME_75),
      hours100: centsToDecimal(payment.hours.OVERTIME_100),
      note: payment.note,
      ...(payment.createdAt ? { createdAt: payment.createdAt } : {}),
    };
  },
};

export const OvertimeRuleMapper = {
  toPrisma(rule: RuleInput) {
    return {
      effectiveFrom: competenceDate(rule.effectiveFrom),
      dailyHours: centsToDecimal(rule.dailyHours),
      weekdayPercent: rule.weekdayPercent,
      weekdayBeyondPercent: rule.weekdayBeyondPercent,
      saturdayPercent: rule.saturdayPercent,
      sundayPercent: rule.sundayPercent,
      holidayPercent: rule.holidayPercent,
      usualDailyLimit: rule.usualDailyLimit === null ? null : centsToDecimal(rule.usualDailyLimit),
      exceptionalDailyLimit: rule.exceptionalDailyLimit === null ? null : centsToDecimal(rule.exceptionalDailyLimit),
      netShortfall: rule.netShortfall,
      note: rule.note,
    };
  },
};
