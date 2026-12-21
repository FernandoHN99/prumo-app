import type { PrismaClient } from "@/generated/prisma/client";
import { competenceOf, currentCompetence } from "@/lib/competence";
import { decimalToCents } from "@/lib/money";
import { getIncomeDb } from "@/modules/income/application/income-db";
import { readStatements, STATEMENT_SELECT } from "@/modules/income/application/payslip-statements";
import type { IncomeMonth } from "@/modules/income/domain/income";

export type IncomeLedger = {
  months: IncomeMonth[];
  /** Empresas dos holerites, da mais recente à mais antiga, para sugerir. */
  employers: string[];
  /** Mês corrente, sugerido nos meses novos. */
  currentCompetence: string;
};

const cents = (value: { toString(): string } | null) => (value === null ? null : decimalToCents(value));
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

/** Meses e holerites do usuário em objetos simples, com valores em centavos. */
export async function readIncomeMonths(prisma: PrismaClient): Promise<IncomeMonth[]> {
  const rows = await prisma.incomeMonth.findMany({
    orderBy: { month: "asc" },
    select: {
      id: true,
      month: true,
      cardSpend: true,
      pixSpend: true,
      mealVoucherSpend: true,
      entries: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, kind: true, label: true, amount: true },
      },
      statements: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: STATEMENT_SELECT },
      documents: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, name: true, sizeBytes: true },
      },
      payslips: {
        orderBy: [{ startsOn: "asc" }, { endsOn: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          kind: true,
          label: true,
          employer: true,
          startsOn: true,
          endsOn: true,
          grossSalary: true,
          netSalary: true,
          prorated: true,
          taxable: true,
        },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    month: competenceOf(row.month),
    cardSpendCents: cents(row.cardSpend),
    pixSpendCents: cents(row.pixSpend),
    mealVoucherSpendCents: cents(row.mealVoucherSpend),
    entries: row.entries.map(({ amount, ...entry }) => ({ ...entry, amountCents: decimalToCents(amount) })),
    documents: row.documents,
    statements: readStatements(row.statements),
    payslips: row.payslips.map(({ grossSalary, netSalary, startsOn, endsOn, ...payslip }) => ({
      ...payslip,
      startsOn: isoDate(startsOn),
      endsOn: isoDate(endsOn),
      grossCents: decimalToCents(grossSalary),
      netCents: decimalToCents(netSalary),
    })),
  }));
}

/** Tudo o que a página de Recebimentos mostra. */
export async function getIncomeLedger(now = new Date()): Promise<IncomeLedger> {
  const months = await readIncomeMonths(await getIncomeDb());
  const employers = [...months]
    .reverse()
    .flatMap((month) => [...month.payslips].reverse().map((payslip) => payslip.employer.trim()))
    .filter((employer, index, all) => employer !== "" && all.indexOf(employer) === index);

  return { months, employers, currentCompetence: currentCompetence(now) };
}
