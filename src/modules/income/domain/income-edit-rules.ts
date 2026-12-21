import { UseCaseError } from "@/core/use-case-error";
import { formatCompetenceLong, type Competence } from "@/lib/competence";
import { MAX_AMOUNT_CENTS, type Cents } from "@/lib/money";
import { ENTRY_PROBLEMS, entryProblem, PAYSLIP_PROBLEMS, payslipProblem, type IncomeEntryKind, type IncomeValues, type IsoDate, type PayslipKind } from "@/modules/income/domain/income";
import { MAX_MONTH_HOURS } from "@/modules/income/domain/income-hours";
import { MAX_MONTH_OVERTIME, type PaymentLine } from "@/modules/income/domain/overtime";
import type { HourRecordInput } from "@/modules/income/domain/payslip-hours";
import type { PayslipStatement } from "@/modules/income/domain/payslip-statement";

// Regras puras da gravação de Renda (specs 088, 100, 105, 107 e 131): o que o mês, os holerites e as horas pagas
// precisam ter antes de gravar.

/** Erro de regra de Renda: a mensagem é a que a tela e o MCP mostram. */
export class IncomeEditError extends UseCaseError {
  readonly code = "INCOME_EDIT";
}

export const UNDO_TTL_MS = 10 * 60 * 1000;
export const MONTH_NOT_FOUND = "Mês não encontrado. Atualize a página e tente de novo.";
export const UNDO_EXPIRED = "Não é mais possível desfazer esta alteração.";
export const PAID_HOURS_NOTE = "Lido do holerite em PDF";

export const monthTaken = (month: Competence) => `${formatCompetenceLong(month)} já está lançado. Abra o mês na tabela para editar.`;

export type PayslipInput = {
  kind: PayslipKind;
  label: string | null;
  employer: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  grossCents: Cents;
  /** Salário líquido do holerite (spec 107); zero quando o líquido do PDF está em outra linha. */
  netCents: Cents;
  prorated: boolean;
  taxable: boolean;
};

export type EntryInput = { kind: IncomeEntryKind; label: string | null; amountCents: Cents };

export type PayslipHoursInput = {
  /** A competência do holerite que pagou as horas. */
  paymentMonth: Competence;
  /** Em que meses de trabalho entraram as horas, por adicional. */
  allocations: { workMonth: Competence; lines: PaymentLine[] }[];
  /** A transcrição do holerite; só grava se o mês dele já está em Recebimentos. */
  hourRecords: HourRecordInput[];
};

export type IncomeMonthInput = {
  month: Competence;
  values: IncomeValues;
  payslips: PayslipInput[];
  /** Entradas do mês fora do holerite (spec 100). Ausente, as que existem ficam; presente, a lista troca inteira. */
  entries?: EntryInput[];
  /** PDFs lidos para ligar ao mês (spec 103); só os do usuário que ainda não têm mês, ou já são deste. */
  documentIds?: string[];
  /** PDFs do mês para remover, com o arquivo. */
  removeDocumentIds?: string[];
  /** Holerites lidos para guardar linha a linha (spec 131); o mesmo holerite substitui o anterior. */
  statements?: PayslipStatement[];
  /** Holerites transcritos do mês para excluir. */
  removeStatementIds?: string[];
  /** As horas extras que este recebimento pagou (spec 105), na mesma transação. Ausente, ficam como estão. */
  overtime?: Pick<PayslipHoursInput, "allocations" | "hourRecords">;
};

/** As regras do domínio também no servidor: entradas válidas e o período de cada holerite no mês do registro. */
export function assertIncomeMonth(input: IncomeMonthInput) {
  for (const entry of input.entries ?? []) {
    const problem = entryProblem(entry);

    if (problem) {
      throw new IncomeEditError(ENTRY_PROBLEMS[problem]);
    }
  }

  for (const payslip of input.payslips) {
    const problem = payslipProblem(input.month, payslip);

    if (problem) {
      throw new IncomeEditError(PAYSLIP_PROBLEMS[problem]);
    }
  }
}

/** A distribuição das horas pagas por um holerite (spec 105) e a transcrição das horas dele (spec 094). */
export function assertPayslipHours(input: PayslipHoursInput) {
  const months = input.allocations.map((allocation) => allocation.workMonth);

  if (new Set(months).size !== months.length) {
    throw new IncomeEditError("Cada mês de trabalho entra uma vez na distribuição do holerite.");
  }

  for (const allocation of input.allocations) {
    const kinds = allocation.lines.map((line) => line.kind);

    if (new Set(kinds).size !== kinds.length) {
      throw new IncomeEditError("Cada adicional entra uma vez em cada mês.");
    }

    for (const line of allocation.lines) {
      if (!Number.isInteger(line.hours) || line.hours < 0 || line.hours > MAX_MONTH_OVERTIME) {
        throw new IncomeEditError("As horas pagas vão de 0 a 744.");
      }
    }

    if (allocation.workMonth > input.paymentMonth) {
      throw new IncomeEditError("Um recebimento não paga horas de um mês de trabalho posterior a ele.");
    }
  }

  const records = input.hourRecords.map((record) => record.kind);

  if (new Set(records).size !== records.length) {
    throw new IncomeEditError("Cada tipo de hora entra uma vez na transcrição do holerite.");
  }

  for (const record of input.hourRecords) {
    if (!Number.isInteger(record.hours) || record.hours < 0 || record.hours > MAX_MONTH_HOURS * 100) {
      throw new IncomeEditError("As horas do holerite vão de 0 a 744.");
    }

    if (!Number.isInteger(record.amountCents) || record.amountCents < 0 || record.amountCents > MAX_AMOUNT_CENTS) {
      throw new IncomeEditError("O valor de uma linha do holerite é inválido.");
    }
  }
}
