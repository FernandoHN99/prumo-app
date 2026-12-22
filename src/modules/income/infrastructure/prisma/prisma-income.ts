import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import { competenceDate, competenceOf, type Competence } from "@/lib/competence";
import { centsToDecimal, type Cents } from "@/lib/money";
import { IncomeUniqueConflict, type DeletedMonthBundle, type IncomeRepository } from "@/modules/income/application/ports/income";
import { readStatements, STATEMENT_SELECT } from "@/modules/income/application/payslip-statements";
import type { IncomeMonth } from "@/modules/income/domain/entities/income-month";
import type { IncomeEntryKind, PayslipKind } from "@/modules/income/domain/income";
import type { HourKind } from "@/modules/income/domain/income-hours";
import type { Hours, OvertimePayKind } from "@/modules/income/domain/overtime";
import type { PayslipStatement } from "@/modules/income/domain/payslip-statement";
import { INCOME_MONTH_INCLUDE, IncomeMonthMapper, StatementMapper } from "@/modules/income/infrastructure/prisma/income-month-mapper";

// Adaptador do Prisma de Renda (spec 142, F5; mapper desde a F7). O cliente está preso ao usuário; o retrato do mês
// excluído e a restauração são os mesmos de antes da F5.

type Transaction = Prisma.TransactionClient;

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

async function unique<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    throw isUniqueViolation(error) ? new IncomeUniqueConflict() : error;
  }
}

const text = (value: { toString(): string } | null) => (value === null ? null : value.toString());

type Bundle = {
  month: { id: string; month: Date; cardSpend: string | null; pixSpend: string | null; mealVoucherSpend: string | null; createdAt: Date };
  payslips: { id: string; incomeMonthId: string; kind: PayslipKind; label: string | null; employer: string; startsOn: Date; endsOn: Date; grossSalary: string; netSalary: string; prorated: boolean; taxable: boolean; createdAt: Date }[];
  entries: { id: string; incomeMonthId: string; createdAt: Date; kind: IncomeEntryKind; label: string | null; amount: string }[];
  hourRecords: { id: string; incomeMonthId: string; kind: HourKind; paidHours: string | null; paidAmount: string | null; note: string | null; createdAt: Date }[];
  statements: Prisma.IncomeStatementGetPayload<{ include: { lines: true } }>[];
  overtimePayments: { id: string; overtimeMonthId: string; paymentMonth: Date; hours50: string; hours75: string; hours100: string; note: string | null; createdAt: Date }[];
};

export class PrismaIncomeRepository implements IncomeRepository {
  constructor(private readonly db: Transaction) {}

  async exists(id: string) {
    return (await this.db.incomeMonth.count({ where: { id } })) > 0;
  }

  async findById(id: string) {
    const row = await this.db.incomeMonth.findFirst({ where: { id }, include: INCOME_MONTH_INCLUDE });
    return row ? IncomeMonthMapper.toDomain(row) : null;
  }

  async monthTaken(month: Competence, exceptId?: string) {
    const where = { month: competenceDate(month), ...(exceptId ? { id: { not: exceptId } } : {}) };
    return (await this.db.incomeMonth.findFirst({ where, select: { id: true } })) !== null;
  }

  async monthAt(month: Competence) {
    return (await this.db.incomeMonth.findFirst({ where: { month: competenceDate(month) }, select: { id: true } }))?.id ?? null;
  }

  async create(month: IncomeMonth) {
    const id = month.id.toString();
    await unique(() => this.db.incomeMonth.create({ data: { id, userId: SCOPED_USER, ...IncomeMonthMapper.toPrisma(month) } }));
    await this.saveChildren(month);
  }

  async save(month: IncomeMonth) {
    await unique(() => this.db.incomeMonth.update({ where: { id: month.id.toString() }, data: IncomeMonthMapper.toPrisma(month) }));
    await this.saveChildren(month);
  }

  /** Holerites e entradas trocam inteiros, e só quando o agregado os trocou. */
  private async saveChildren(month: IncomeMonth) {
    const incomeMonthId = month.id.toString();

    if (month.payslipsChanged) {
      await this.db.incomePayslip.deleteMany({ where: { incomeMonthId } });
      if (month.payslips.length > 0) {
        await this.db.incomePayslip.createMany({
          data: month.payslips.map((payslip) => ({ ...IncomeMonthMapper.payslipToPrisma(payslip), userId: SCOPED_USER, incomeMonthId })),
        });
      }
    }

    if (month.entriesChanged) {
      await this.db.incomeEntry.deleteMany({ where: { incomeMonthId } });
      if (month.entries.length > 0) {
        await this.db.incomeEntry.createMany({
          data: month.entries.map((entry) => ({ ...IncomeMonthMapper.entryToPrisma(entry), userId: SCOPED_USER, incomeMonthId })),
        });
      }
    }
  }

  async linkDocuments(monthId: string, ids: readonly string[]) {
    if (ids.length === 0) return 0;
    const { count } = await this.db.incomeDocument.updateMany({
      where: { id: { in: [...ids] }, OR: [{ incomeMonthId: null }, { incomeMonthId: monthId }] },
      data: { incomeMonthId: monthId },
    });
    return count;
  }

  async removeDocuments(monthId: string, ids: readonly string[]) {
    if (ids.length === 0) return [];
    const found = await this.db.incomeDocument.findMany({ where: { id: { in: [...ids] }, incomeMonthId: monthId }, select: { id: true, storage: true, storageKey: true } });
    await this.db.incomeDocument.deleteMany({ where: { id: { in: found.map((document) => document.id) } } });
    return found.map(({ storage, storageKey }) => ({ storage, storageKey }));
  }

  async statements(monthId: string) {
    return readStatements(await this.db.incomeStatement.findMany({ where: { incomeMonthId: monthId }, select: STATEMENT_SELECT }));
  }

  async statementExists(id: string) {
    return (await this.db.incomeStatement.count({ where: { id } })) > 0;
  }

  async deleteStatements(ids: readonly string[], monthId?: string) {
    return (await this.db.incomeStatement.deleteMany({ where: { id: { in: [...ids] }, ...(monthId ? { incomeMonthId: monthId } : {}) } })).count;
  }

  async createStatement(monthId: string, statement: PayslipStatement, id?: string) {
    const created = await this.db.incomeStatement.create({
      data: { ...(id ? { id } : {}), userId: SCOPED_USER, incomeMonthId: monthId, ...StatementMapper.toPrisma(statement) },
      select: { id: true },
    });
    await this.db.incomeStatementLine.createMany({
      data: StatementMapper.linesToPrisma(statement).map((line) => ({ ...line, userId: SCOPED_USER, statementId: created.id })),
    });
    return created.id;
  }

  countPayments(paymentMonth: Competence) {
    return this.db.overtimePayment.count({ where: { paymentMonth: competenceDate(paymentMonth) } });
  }

  async movePayments(from: Competence, to: Competence) {
    await this.db.overtimePayment.updateMany({ where: { paymentMonth: competenceDate(from) }, data: { paymentMonth: competenceDate(to) } });
  }

  async overtimeMonthAt(month: Competence) {
    return (await this.db.overtimeMonth.findFirst({ where: { month: competenceDate(month) }, select: { id: true } }))?.id ?? null;
  }

  async deletePaymentsExcept(paymentMonth: Competence, keepOvertimeMonthIds: readonly string[]) {
    const where = { paymentMonth: competenceDate(paymentMonth), overtimeMonthId: { notIn: [...keepOvertimeMonthIds] } };
    return (await this.db.overtimePayment.deleteMany({ where })).count;
  }

  async savePayment(overtimeMonthId: string, month: Competence, paid: Record<OvertimePayKind, Hours>, note: string) {
    const paymentMonth = competenceDate(month);
    const hours = { hours50: centsToDecimal(paid.OVERTIME_50), hours75: centsToDecimal(paid.OVERTIME_75), hours100: centsToDecimal(paid.OVERTIME_100) };
    const existing = await this.db.overtimePayment.findFirst({ where: { overtimeMonthId, paymentMonth }, select: { id: true } });

    if (existing) {
      await this.db.overtimePayment.updateMany({ where: { id: existing.id }, data: hours });
    } else {
      await this.db.overtimePayment.create({ data: { id: randomUUID(), userId: SCOPED_USER, overtimeMonthId, paymentMonth, ...hours, note } });
    }
  }

  async saveHourRecord(monthId: string, kind: HourKind, paid: { paidHours: Hours; paidAmount: Cents; note: string }) {
    const data = { paidHours: centsToDecimal(paid.paidHours), paidAmount: centsToDecimal(paid.paidAmount), note: paid.note };
    const existing = await this.db.incomeHourRecord.findFirst({ where: { incomeMonthId: monthId, kind }, select: { id: true } });

    if (existing) {
      await this.db.incomeHourRecord.updateMany({ where: { id: existing.id }, data });
    } else {
      await this.db.incomeHourRecord.create({ data: { userId: SCOPED_USER, incomeMonthId: monthId, kind, ...data } });
    }
  }

  async deleteMonth(id: string) {
    const row = await this.db.incomeMonth.findFirst({
      where: { id },
      select: {
        id: true,
        month: true,
        cardSpend: true,
        pixSpend: true,
        mealVoucherSpend: true,
        createdAt: true,
        payslips: {
          select: { id: true, incomeMonthId: true, kind: true, label: true, employer: true, startsOn: true, endsOn: true, grossSalary: true, netSalary: true, prorated: true, taxable: true, createdAt: true },
        },
        entries: { select: { id: true, incomeMonthId: true, kind: true, label: true, amount: true, createdAt: true } },
        documents: { select: { storage: true, storageKey: true } },
        statements: { include: { lines: true } },
        hourRecords: { select: { id: true, incomeMonthId: true, kind: true, paidHours: true, paidAmount: true, note: true, createdAt: true } },
      },
    });

    if (!row) {
      return null;
    }

    // As horas extras que este recebimento pagou saem com ele: dinheiro e horas são um registro só.
    const payments = await this.db.overtimePayment.findMany({
      where: { paymentMonth: row.month },
      select: { id: true, overtimeMonthId: true, paymentMonth: true, hours50: true, hours75: true, hours100: true, note: true, createdAt: true },
    });
    await this.db.overtimePayment.deleteMany({ where: { paymentMonth: row.month } });
    await this.db.incomeMonth.deleteMany({ where: { id } });

    const { payslips, entries, documents, hourRecords, statements, cardSpend, pixSpend, mealVoucherSpend, ...month } = row;
    const bundle: Bundle = {
      month: { ...month, cardSpend: text(cardSpend), pixSpend: text(pixSpend), mealVoucherSpend: text(mealVoucherSpend) },
      payslips: payslips.map(({ grossSalary, netSalary, ...payslip }) => ({ ...payslip, grossSalary: grossSalary.toString(), netSalary: netSalary.toString() })),
      entries: entries.map(({ amount, ...entry }) => ({ ...entry, amount: amount.toString() })),
      overtimePayments: payments.map(({ hours50, hours75, hours100, ...payment }) => ({ ...payment, hours50: hours50.toString(), hours75: hours75.toString(), hours100: hours100.toString() })),
      statements,
      hourRecords: hourRecords.map(({ paidHours, paidAmount, ...record }) => ({ ...record, paidHours: text(paidHours), paidAmount: text(paidAmount) })),
    };

    return { bundle: { month: competenceOf(month.month), detail: bundle } as DeletedMonthBundle, files: documents };
  }

  async restoreMonth(stored: DeletedMonthBundle) {
    const entry = (stored as unknown as { detail: Bundle }).detail;
    await this.db.incomeMonth.create({ data: { ...entry.month, userId: SCOPED_USER } });

    if (entry.payslips.length > 0) {
      await this.db.incomePayslip.createMany({ data: entry.payslips.map((payslip) => ({ ...payslip, userId: SCOPED_USER })) });
    }

    if (entry.entries.length > 0) {
      await this.db.incomeEntry.createMany({ data: entry.entries.map((other) => ({ ...other, userId: SCOPED_USER })) });
    }

    // As horas pagas voltam para os meses de trabalho que ainda existem.
    if (entry.overtimePayments.length > 0) {
      const alive = new Set(
        (await this.db.overtimeMonth.findMany({ where: { id: { in: entry.overtimePayments.map((payment) => payment.overtimeMonthId) } }, select: { id: true } })).map((month) => month.id),
      );
      const back = entry.overtimePayments.filter((payment) => alive.has(payment.overtimeMonthId));
      if (back.length > 0) await this.db.overtimePayment.createMany({ data: back.map((payment) => ({ ...payment, userId: SCOPED_USER })), skipDuplicates: true });
    }

    for (const { lines, ...statement } of entry.statements) {
      await this.db.incomeStatement.create({ data: { ...statement, userId: SCOPED_USER } });
      if (lines.length > 0) await this.db.incomeStatementLine.createMany({ data: lines.map((line) => ({ ...line, userId: SCOPED_USER })) });
    }

    if (entry.hourRecords.length > 0) {
      await this.db.incomeHourRecord.createMany({ data: entry.hourRecords.map((record) => ({ ...record, userId: SCOPED_USER })) });
    }
  }
}

export class PrismaIncomeUnitOfWork implements UnitOfWork<IncomeRepository> {
  constructor(private readonly prisma: PrismaClient) {}

  run<T>(work: (income: IncomeRepository) => Promise<T>) {
    return this.prisma.$transaction((transaction) => work(new PrismaIncomeRepository(transaction)), { maxWait: 10_000, timeout: 30_000 });
  }
}
