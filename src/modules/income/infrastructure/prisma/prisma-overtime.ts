import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import { readOvertimeRules, recomputeImportedTotals } from "@/modules/income/application/overtime-data";
import {
  OvertimeUniqueConflict,
  type DeletedOvertimeMonth,
  type OvertimeMonthData,
  type OvertimeRepository,
  type PaymentRow,
  type RuleRow,
} from "@/modules/income/application/ports/overtime";
import type { DayType } from "@/modules/income/domain/overtime";

// Adaptador do Prisma das horas extras (spec 142, F5). O cliente está preso ao usuário; a leitura da regra e o
// recálculo dos meses importados são os de `overtime-data.ts`, comuns à importação da folha.

type Transaction = Prisma.TransactionClient;

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

type Bundle = {
  month: Prisma.OvertimeMonthUncheckedCreateInput;
  days: Prisma.OvertimeDayUncheckedCreateInput[];
  payments: Prisma.OvertimePaymentUncheckedCreateInput[];
};

export class PrismaOvertimeRepository implements OvertimeRepository {
  constructor(private readonly db: Transaction) {}

  async monthById(id: string) {
    const month = await this.db.overtimeMonth.findFirst({ where: { id }, select: { id: true, shortfallHours: true } });
    return month ? { id: month.id, shortfallHours: month.shortfallHours.toString() } : null;
  }

  async monthAt(month: Date) {
    const found = await this.db.overtimeMonth.findFirst({ where: { month }, select: { id: true, shortfallHours: true } });
    return found ? { id: found.id, shortfallHours: found.shortfallHours.toString() } : null;
  }

  async monthTaken(month: Date, exceptId?: string) {
    return (await this.db.overtimeMonth.findFirst({ where: { month, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) !== null;
  }

  async dayDate(dayId: string, monthId: string) {
    return (await this.db.overtimeDay.findFirst({ where: { id: dayId, overtimeMonthId: monthId }, select: { date: true } }))?.date ?? null;
  }

  async setDayType(dayId: string, dayType: DayType, manualType: boolean) {
    await this.db.overtimeDay.updateMany({ where: { id: dayId }, data: { dayType, manualType } });
  }

  async days(monthId: string) {
    const rows = await this.db.overtimeDay.findMany({ where: { overtimeMonthId: monthId }, orderBy: { date: "asc" }, select: { date: true, hours: true, dayType: true } });
    return rows.map((row) => ({ date: row.date, hours: row.hours.toString(), dayType: row.dayType as DayType }));
  }

  rules() {
    return readOvertimeRules(this.db);
  }

  async saveMonth(id: string, data: OvertimeMonthData, exists: boolean) {
    try {
      if (exists) {
        await this.db.overtimeMonth.updateMany({ where: { id }, data: data as Prisma.OvertimeMonthUncheckedUpdateManyInput });
      } else {
        await this.db.overtimeMonth.create({ data: { ...data, id, userId: SCOPED_USER } as Prisma.OvertimeMonthUncheckedCreateInput });
      }
    } catch (error) {
      throw isUniqueViolation(error) ? new OvertimeUniqueConflict() : error;
    }
  }

  async paymentsCreatedAt(monthId: string) {
    const stored = await this.db.overtimePayment.findMany({ where: { overtimeMonthId: monthId }, select: { id: true, createdAt: true } });
    return new Map(stored.map((payment) => [payment.id, payment.createdAt]));
  }

  async replacePayments(monthId: string, payments: readonly PaymentRow[]) {
    await this.db.overtimePayment.deleteMany({ where: { overtimeMonthId: monthId } });

    if (payments.length > 0) {
      try {
        await this.db.overtimePayment.createMany({ data: payments.map((payment) => ({ ...payment, userId: SCOPED_USER, overtimeMonthId: monthId })) });
      } catch (error) {
        throw isUniqueViolation(error) ? new OvertimeUniqueConflict() : error;
      }
    }
  }

  async deleteMonth(id: string) {
    const row = await this.db.overtimeMonth.findFirst({ where: { id }, include: { days: true, payments: true } });

    if (!row) {
      return null;
    }

    await this.db.overtimeMonth.deleteMany({ where: { id } });
    const { days, payments, ...month } = row;
    const bundle: Bundle = { month, days, payments };
    return { month: row.month, detail: bundle } as unknown as DeletedOvertimeMonth;
  }

  async restoreMonth(stored: DeletedOvertimeMonth) {
    const entry = (stored as unknown as { detail: Bundle }).detail;
    await this.db.overtimeMonth.create({ data: { ...entry.month, userId: SCOPED_USER } });

    if (entry.days.length > 0) {
      await this.db.overtimeDay.createMany({ data: entry.days.map((dayRow) => ({ ...dayRow, userId: SCOPED_USER })) });
    }

    if (entry.payments.length > 0) {
      await this.db.overtimePayment.createMany({ data: entry.payments.map((payment) => ({ ...payment, userId: SCOPED_USER })) });
    }
  }

  async replaceRules(rules: readonly RuleRow[]) {
    await this.db.overtimeRule.deleteMany({});

    if (rules.length > 0) {
      await this.db.overtimeRule.createMany({ data: rules.map((rule) => ({ ...rule, userId: SCOPED_USER })) as Prisma.OvertimeRuleCreateManyInput[] });
    }
  }

  async recomputeImported() {
    await recomputeImportedTotals(this.db);
  }
}

export class PrismaOvertimeUnitOfWork implements UnitOfWork<OvertimeRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (overtime: OvertimeRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaOvertimeRepository(transaction)), { maxWait: 10_000, timeout: 30_000 });
  }
}
