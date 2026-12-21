import type { Either } from "@/core/either";
import type { Prisma } from "@/generated/prisma/client";
import type { Competence } from "@/lib/competence";
import { decimalToCents } from "@/lib/money";
import { getIncomeContext } from "@/modules/income/application/income-db";
import { makeIncomeEditing } from "@/modules/income/composition/income";
import type { IncomeEditError } from "@/modules/income/domain/income-edit-rules";
import type { PayslipStatement, StoredStatement } from "@/modules/income/domain/payslip-statement";

// O holerite transcrito linha a linha (spec 131): a leitura (`STATEMENT_SELECT`, `readStatements`) e as entradas do MCP.
// Desde a F5 da spec 142 a gravação está em `IncomeEditing` (com o mês ou um de cada vez), que tira os identificadores
// comuns (CPF, conta, e-mail, telefone) de todo texto antes de gravar.

export const STATEMENT_SELECT = {
  id: true,
  employer: true,
  reference: true,
  paymentDate: true,
  earningsTotal: true,
  deductionsTotal: true,
  netTotal: true,
  sourceName: true,
  lines: { orderBy: [{ position: "asc" }, { id: "asc" }], select: { code: true, description: true, quantity: true, amount: true, column: true } },
} satisfies Prisma.IncomeStatementSelect;

type StatementRow = Prisma.IncomeStatementGetPayload<{ select: typeof STATEMENT_SELECT }>;

const cents = (value: { toString(): string } | null) => (value === null ? null : decimalToCents(value));

export function readStatements(rows: readonly StatementRow[]): StoredStatement[] {
  return rows.map(({ paymentDate, earningsTotal, deductionsTotal, netTotal, lines, ...row }) => ({
    ...row,
    paymentDate: paymentDate?.toISOString().slice(0, 10) ?? null,
    earningsCents: cents(earningsTotal),
    deductionsCents: cents(deductionsTotal),
    netCents: cents(netTotal),
    lines: lines.map(({ amount, ...line }) => ({ ...line, amountCents: decimalToCents(amount) })),
  }));
}

function unwrap<T>(result: Either<IncomeEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Grava um holerite num mês já lançado (MCP); repetir o pedido não grava de novo. */
export async function saveStatement(month: Competence, statement: PayslipStatement, requestId: string): Promise<{ id: string; repeated: boolean; replaced: number }> {
  return unwrap(await makeIncomeEditing(await getIncomeContext()).saveStatement(month, statement, requestId));
}

export async function deleteStatement(id: string) {
  unwrap(await makeIncomeEditing(await getIncomeContext()).deleteStatement(id));
}
