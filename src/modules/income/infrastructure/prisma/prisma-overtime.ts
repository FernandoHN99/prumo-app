import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { competenceDate, competenceOf, type Competence } from "@/lib/competence";
import { decimalToCents } from "@/lib/money";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import { readOvertimeRules, recomputeImportedTotals } from "@/modules/income/application/overtime-data";
import { OvertimeUniqueConflict, type DeletedOvertimeMonth, type OvertimeRepository } from "@/modules/income/application/ports/overtime";
import type { OvertimeMonth } from "@/modules/income/domain/entities/overtime-month";
import type { DayType } from "@/modules/income/domain/overtime";
import type { RuleInput } from "@/modules/income/domain/overtime-edit-rules";
import {
  OVERTIME_MONTH_INCLUDE,
  OvertimeMonthMapper,
  OvertimePaymentMapper,
  OvertimeRuleMapper,
} from "@/modules/income/infrastructure/prisma/overtime-month-mapper";

// Adaptador do Prisma das horas extras (spec 142, F5; mapper desde a F7). O cliente está preso ao usuário; a leitura
// da regra e o recálculo dos meses importados são os de `overtime-data.ts`, comuns à importação da folha.

type Transaction = Prisma.TransactionClient;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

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

  async findById(id: string) {
    const row = await this.db.overtimeMonth.findFirst({ where: { id }, include: OVERTIME_MONTH_INCLUDE });
    return row ? OvertimeMonthMapper.toDomain(row) : null;
  }

  async findAt(month: Competence) {
    const row = await this.db.overtimeMonth.findFirst({ where: { month: competenceDate(month) }, include: OVERTIME_MONTH_INCLUDE });
    return row ? OvertimeMonthMapper.toDomain(row) : null;
  }

  async monthTaken(month: Competence, exceptId?: string) {
    const where = { month: competenceDate(month), ...(exceptId ? { id: { not: exceptId } } : {}) };
    return (await this.db.overtimeMonth.findFirst({ where, select: { id: true } })) !== null;
  }

  async create(month: OvertimeMonth) {
    await this.unique(() => this.db.overtimeMonth.create({ data: { ...OvertimeMonthMapper.toPrisma(month), id: month.id.toString(), userId: SCOPED_USER } }));
    await this.savePayments(month);
  }

  async save(month: OvertimeMonth) {
    await this.unique(() => this.db.overtimeMonth.updateMany({ where: { id: month.id.toString() }, data: OvertimeMonthMapper.toPrisma(month) }));
    await this.savePayments(month);
  }

  /**
   * Os pagamentos saem e voltam como estão no agregado (com o id e a data de criação dos que já existiam), o que deixa
   * trocar o holerite de dois pagamentos sem esbarrar na unicidade.
   */
  private async savePayments(month: OvertimeMonth) {
    if (!month.paymentsChanged) {
      return;
    }

    const overtimeMonthId = month.id.toString();
    await this.db.overtimePayment.deleteMany({ where: { overtimeMonthId } });

    if (month.payments.length > 0) {
      const data = month.payments.map((payment) => ({ ...OvertimePaymentMapper.toPrisma(payment), userId: SCOPED_USER, overtimeMonthId }));
      await this.unique(() => this.db.overtimePayment.createMany({ data }));
    }
  }

  private async unique(write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      throw isUniqueViolation(error) ? new OvertimeUniqueConflict() : error;
    }
  }

  async dayDate(dayId: string, monthId: string) {
    const row = await this.db.overtimeDay.findFirst({ where: { id: dayId, overtimeMonthId: monthId }, select: { date: true } });
    return row ? isoDate(row.date) : null;
  }

  async setDayType(dayId: string, dayType: DayType, manualType: boolean) {
    await this.db.overtimeDay.updateMany({ where: { id: dayId }, data: { dayType, manualType } });
  }

  async days(monthId: string) {
    const rows = await this.db.overtimeDay.findMany({ where: { overtimeMonthId: monthId }, orderBy: { date: "asc" }, select: { date: true, hours: true, dayType: true } });
    return rows.map((row) => ({ date: isoDate(row.date), hours: decimalToCents(row.hours), dayType: row.dayType as DayType }));
  }

  rules() {
    return readOvertimeRules(this.db);
  }

  async deleteMonth(id: string) {
    const row = await this.db.overtimeMonth.findFirst({ where: { id }, include: { days: true, payments: true } });

    if (!row) {
      return null;
    }

    await this.db.overtimeMonth.deleteMany({ where: { id } });
    const { days, payments, ...month } = row;
    const bundle: Bundle = { month, days, payments };
    return { month: competenceOf(row.month), detail: bundle } as DeletedOvertimeMonth;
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

  async replaceRules(rules: readonly RuleInput[]) {
    await this.db.overtimeRule.deleteMany({});

    if (rules.length > 0) {
      await this.db.overtimeRule.createMany({ data: rules.map((rule) => ({ ...OvertimeRuleMapper.toPrisma(rule), userId: SCOPED_USER })) });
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
