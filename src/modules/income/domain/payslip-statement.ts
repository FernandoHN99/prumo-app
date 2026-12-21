import { formatCents as brl, type Cents } from "@/lib/money";
import type { IsoDate } from "@/modules/income/domain/income";
import { redactIdentifiers } from "@/modules/documents/domain/redaction";

// O holerite transcrito linha a linha (spec 131): a cópia do que o PDF diz, só para consulta. Dinheiro em centavos.
// Fica sem zod porque roda no navegador.

export const PAYSLIP_COLUMNS = ["EARNING", "DEDUCTION", "INFORMATIVE"] as const;
export type PayslipColumn = (typeof PAYSLIP_COLUMNS)[number];

export const PAYSLIP_COLUMN_LABELS: Record<PayslipColumn, string> = {
  EARNING: "Proventos",
  DEDUCTION: "Descontos",
  INFORMATIVE: "Bases e informativos",
};

/** O mesmo teto da leitura por IA: um holerite não passa disso. */
export const MAX_STATEMENT_LINES = 80;

export type StatementLine = {
  code: string | null;
  description: string;
  /** Referência ou quantidade como impressa. */
  quantity: string | null;
  amountCents: Cents;
  column: PayslipColumn;
};

export type PayslipStatement = {
  employer: string | null;
  reference: string | null;
  paymentDate: IsoDate | null;
  earningsCents: Cents | null;
  deductionsCents: Cents | null;
  netCents: Cents | null;
  /** Nome do arquivo lido. */
  sourceName: string | null;
  lines: StatementLine[];
};

export type StoredStatement = PayslipStatement & { id: string };

/** Sem identificadores e dentro do limite do campo: o marcador pode ser maior que o que substitui. */
const clean = (text: string | null, max: number) => (text === null ? null : redactIdentifiers(text.replace(/\s+/g, " ").trim()).slice(0, max).trim() || null);

/** O holerite como é guardado (spec 131): sem identificadores pessoais e dentro dos limites de cada campo. */
export function cleanStatement(statement: PayslipStatement): PayslipStatement {
  return {
    ...statement,
    employer: clean(statement.employer, 120),
    reference: clean(statement.reference, 40),
    sourceName: clean(statement.sourceName, 120),
    lines: statement.lines.map((line) => ({
      ...line,
      code: clean(line.code, 20),
      description: clean(line.description, 120) ?? "-",
      quantity: clean(line.quantity, 30),
    })),
  };
}

const totalsOf = (statement: PayslipStatement) => [statement.earningsCents, statement.deductionsCents, statement.netCents];
/** Os valores de proventos e descontos. Os informativos ficam fora: a transcrição deles varia entre leituras. */
const amountsOf = (statement: PayslipStatement) =>
  statement.lines
    .filter((line) => line.column !== "INFORMATIVE")
    .map((line) => `${line.column}:${line.amountCents}`)
    .sort()
    .join("|");

/**
 * O mesmo holerite lido de novo: os mesmos totais impressos e os mesmos valores de proventos e descontos. Só os totais
 * não bastam (dois pagamentos iguais no total podem ter linhas diferentes). Vale dentro de um mês; quem lê de novo
 * substitui o anterior em vez de duplicar.
 */
export function sameStatement(a: PayslipStatement, b: PayslipStatement) {
  const first = totalsOf(a);
  return totalsOf(b).every((total, index) => total === first[index]) && amountsOf(a) === amountsOf(b);
}

export const columnSum = (statement: PayslipStatement, column: PayslipColumn) =>
  statement.lines.reduce((total, line) => (line.column === column ? total + line.amountCents : total), 0);

/** O que não fecha entre as linhas e os totais impressos, para quem gravou conferir. */
export function statementMismatches(statement: PayslipStatement): string[] {
  const found: string[] = [];
  const earnings = columnSum(statement, "EARNING");
  const deductions = columnSum(statement, "DEDUCTION");

  if (statement.earningsCents !== null && earnings !== statement.earningsCents) {
    found.push(`A soma dos proventos (${brl(earnings)}) não bate com o total (${brl(statement.earningsCents)}).`);
  }
  if (statement.deductionsCents !== null && deductions !== statement.deductionsCents) {
    found.push(`A soma dos descontos (${brl(deductions)}) não bate com o total (${brl(statement.deductionsCents)}).`);
  }
  if (statement.netCents !== null && statement.earningsCents !== null && statement.deductionsCents !== null && statement.earningsCents - statement.deductionsCents !== statement.netCents) {
    found.push("Proventos menos descontos não dão o líquido informado.");
  }

  return found;
}
