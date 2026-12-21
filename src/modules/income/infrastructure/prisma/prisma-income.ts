import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { UnitOfWork } from "@/core/unit-of-work";
import { SCOPED_USER } from "@/lib/scoped-prisma";
import {
  IncomeUniqueConflict,
  type DeletedMonthBundle,
  type IncomeEntryRow,
  type IncomeRepository,
  type MonthValues,
  type PaymentHours,
  type PayslipRow,
  type StatementRow,
} from "@/modules/income/application/ports/income";
import { readStatements, STATEMENT_SELECT } from "@/modules/income/application/payslip-statements";
import type { HourKind } from "@/modules/income/domain/income-hours";

// Adaptador do Prisma de Renda (spec 142, F5). O cliente está preso ao usuário; o retrato do mês excluído e a
// restauração são os mesmos de antes da F5.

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
  payslips: (Omit<PayslipRow, "grossSalary" | "netSalary"> & { id: string; incomeMonthId: string; grossSalary: string; netSalary: string; createdAt: Date })[];
  entries: (IncomeEntryRow & { id: string; incomeMonthId: string })[];
  hourRecords: { id: string; incomeMonthId: string; kind: HourKind; paidHours: string | null; paidAmount: string | null; note: string | null; createdAt: Date }[];
  statements: Prisma.IncomeStatementGetPayload<{ include: { lines: true } }>[];
  overtimePayments: { id: string; overtimeMonthId: string; paymentMonth: Date; hours50: string; hours75: string; hours100: string; note: string | null; createdAt: Date }[];
};

export class PrismaIncomeRepository implements IncomeRepository {
  constructor(private readonly db: Transaction) {}

  async monthExists(id: string) {
    return (await this.db.incomeMonth.count({ where: { id } })) > 0;
  }

  async monthTaken(month: Date, exceptId?: string) {
    return (await this.db.incomeMonth.findFirst({ where: { month, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) !== null;
  }

  async monthAt(month: Date) {
    return (await this.db.incomeMonth.findFirst({ where: { month }, select: { id: true } }))?.id ?? null;
  }

  month(id: string) {
    return this.db.incomeMonth.findFirst({ where: { id }, select: { id: true, month: true } });
  }

  async createMonth(id: string, month: Date, values: MonthValues) {
    await unique(() => this.db.incomeMonth.create({ data: { id, userId: SCOPED_USER, month, ...values } }));
  }

  async updateMonth(id: string, month: Date, values: MonthValues) {
    await unique(() => this.db.incomeMonth.update({ where: { id }, data: { month, ...values } }));
  }

  async replacePayslips(monthId: string, payslips: readonly PayslipRow[]) {
    await this.db.incomePayslip.deleteMany({ where: { incomeMonthId: monthId } });
    if (payslips.length > 0) {
      await this.db.incomePayslip.createMany({ data: payslips.map((payslip) => ({ ...payslip, userId: SCOPED_USER, incomeMonthId: monthId })) });
    }
  }

  async replaceEntries(monthId: string, entries: readonly IncomeEntryRow[]) {
    await this.db.incomeEntry.deleteMany({ where: { incomeMonthId: monthId } });
    if (entries.length > 0) {
      await this.db.incomeEntry.createMany({ data: entries.map((entry) => ({ ...entry, userId: SCOPED_USER, incomeMonthId: monthId })) });
    }
  }

  async linkDocuments(monthId: string, ids: readonly string[]) {
    if (ids.length === 0) return;
    await this.db.incomeDocument.updateMany({
      where: { id: { in: [...ids] }, OR: [{ incomeMonthId: null }, { incomeMonthId: monthId }] },
      data: { incomeMonthId: monthId },
    });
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

  async createStatement(monthId: string, { lines, ...statement }: StatementRow, id?: string) {
    const created = await this.db.incomeStatement.create({
      data: { ...(id ? { id } : {}), userId: SCOPED_USER, incomeMonthId: monthId, ...statement },
      select: { id: true },
    });
    await this.db.incomeStatementLine.createMany({
      data: lines.map((line) => ({ ...line, userId: SCOPED_USER, statementId: created.id })) as Prisma.IncomeStatementLineCreateManyInput[],
    });
    return created.id;
  }

  countPayments(paymentMonth: Date) {
    return this.db.overtimePayment.count({ where: { paymentMonth } });
  }

  async movePayments(from: Date, to: Date) {
    await this.db.overtimePayment.updateMany({ where: { paymentMonth: from }, data: { paymentMonth: to } });
  }

  async overtimeMonthAt(month: Date) {
    return (await this.db.overtimeMonth.findFirst({ where: { month }, select: { id: true } }))?.id ?? null;
  }

  async deletePaymentsExcept(paymentMonth: Date, keepOvertimeMonthIds: readonly string[]) {
    return (await this.db.overtimePayment.deleteMany({ where: { paymentMonth, overtimeMonthId: { notIn: [...keepOvertimeMonthIds] } } })).count;
  }

  async savePayment(overtimeMonthId: string, paymentMonth: Date, hours: PaymentHours, note: string) {
    const existing = await this.db.overtimePayment.findFirst({ where: { overtimeMonthId, paymentMonth }, select: { id: true } });

    if (existing) {
      await this.db.overtimePayment.updateMany({ where: { id: existing.id }, data: hours });
    } else {
      await this.db.overtimePayment.create({ data: { id: randomUUID(), userId: SCOPED_USER, overtimeMonthId, paymentMonth, ...hours, note } });
    }
  }

  async saveHourRecord(monthId: string, kind: HourKind, data: { paidHours: string; paidAmount: string; note: string }) {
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

    return { bundle: { ...bundle, month: month.month, detail: bundle } as unknown as DeletedMonthBundle, files: documents };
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
