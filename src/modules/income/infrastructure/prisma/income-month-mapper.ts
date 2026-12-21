import type { Prisma } from "@/generated/prisma/client";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { competenceDate, competenceOf } from "@/lib/competence";
import { centsToDecimal, decimalToCents, type Cents } from "@/lib/money";
import { IncomeEntry } from "@/modules/income/domain/entities/income-entry";
import { IncomeMonth } from "@/modules/income/domain/entities/income-month";
import { Payslip } from "@/modules/income/domain/entities/payslip";
import type { IncomeEntryKind, PayslipKind } from "@/modules/income/domain/income";
import type { PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Tradução entre as linhas de Renda e o agregado `IncomeMonth` (spec 142, F7): competência ↔ dia 1, data ISO ↔
// `Date`, centavos ↔ decimal. As colunas antigas `net_income` e `meal_voucher` não são lidas nem gravadas (spec 107).

const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const decimal = (cents: Cents | null) => (cents === null ? null : centsToDecimal(cents));
const cents = (value: Prisma.Decimal | null) => (value === null ? null : decimalToCents(value));

export const INCOME_MONTH_INCLUDE = {
  payslips: { orderBy: [{ startsOn: "asc" as const }, { createdAt: "asc" as const }] },
  entries: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] },
} satisfies Prisma.IncomeMonthInclude;

type MonthRow = Prisma.IncomeMonthGetPayload<{ include: typeof INCOME_MONTH_INCLUDE }>;

export const IncomeMonthMapper = {
  toDomain(row: MonthRow) {
    return IncomeMonth.restore(
      {
        month: competenceOf(row.month),
        values: { cardSpendCents: cents(row.cardSpend), pixSpendCents: cents(row.pixSpend), mealVoucherSpendCents: cents(row.mealVoucherSpend) },
        payslips: row.payslips.map((payslip) =>
          Payslip.create(
            {
              kind: payslip.kind as PayslipKind,
              label: payslip.label,
              employer: payslip.employer,
              startsOn: isoDate(payslip.startsOn),
              endsOn: isoDate(payslip.endsOn),
              grossCents: decimalToCents(payslip.grossSalary),
              netCents: decimalToCents(payslip.netSalary),
              prorated: payslip.prorated,
              taxable: payslip.taxable,
            },
            new UniqueEntityId(payslip.id),
          ),
        ),
        entries: row.entries.map((entry) =>
          IncomeEntry.create(
            { kind: entry.kind as IncomeEntryKind, label: entry.label, amountCents: decimalToCents(entry.amount), createdAt: entry.createdAt },
            new UniqueEntityId(entry.id),
          ),
        ),
      },
      new UniqueEntityId(row.id),
    );
  },

  toPrisma(month: IncomeMonth) {
    return {
      month: competenceDate(month.month),
      cardSpend: decimal(month.values.cardSpendCents),
      pixSpend: decimal(month.values.pixSpendCents),
      mealVoucherSpend: decimal(month.values.mealVoucherSpendCents),
    };
  },

  payslipToPrisma(payslip: Payslip) {
    return {
      kind: payslip.kind,
      label: payslip.label,
      employer: payslip.employer,
      startsOn: day(payslip.startsOn),
      endsOn: day(payslip.endsOn),
      grossSalary: centsToDecimal(payslip.grossCents),
      netSalary: centsToDecimal(payslip.netCents),
      prorated: payslip.prorated,
      taxable: payslip.taxable,
    };
  },

  entryToPrisma(entry: IncomeEntry) {
    return { createdAt: entry.createdAt, kind: entry.kind, label: entry.label, amount: centsToDecimal(entry.amountCents) };
  },
};

export const StatementMapper = {
  toPrisma(statement: PayslipStatement) {
    return {
      employer: statement.employer,
      reference: statement.reference,
      paymentDate: statement.paymentDate ? day(statement.paymentDate) : null,
      earningsTotal: decimal(statement.earningsCents),
      deductionsTotal: decimal(statement.deductionsCents),
      netTotal: decimal(statement.netCents),
      sourceName: statement.sourceName,
    };
  },

  linesToPrisma(statement: PayslipStatement) {
    return statement.lines.map((line, position) => ({
      position,
      code: line.code,
      description: line.description,
      quantity: line.quantity,
      amount: centsToDecimal(line.amountCents),
      column: line.column,
    }));
  },
};
