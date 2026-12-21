import type { HourKind } from "@/modules/income/domain/income-hours";
import type { IncomeEntryKind, PayslipKind } from "@/modules/income/domain/income";
import type { StoredStatement } from "@/modules/income/domain/payslip-statement";

// Portas de Renda (spec 142, F5): o mês de dinheiro e tudo que grava junto (holerites, entradas, anexos, transcrição,
// horas pagas). Preso ao usuário e à transação. Valores já no formato de gravação (decimais em texto, datas em `Date`).

/** O banco recusou por unicidade (id do pedido, mês já lançado). */
export class IncomeUniqueConflict extends Error {}

export type MonthValues = { cardSpend: string | null; pixSpend: string | null; mealVoucherSpend: string | null };

export type PayslipRow = {
  kind: PayslipKind;
  label: string | null;
  employer: string;
  startsOn: Date;
  endsOn: Date;
  grossSalary: string;
  netSalary: string;
  prorated: boolean;
  taxable: boolean;
};

export type IncomeEntryRow = { createdAt: Date; kind: IncomeEntryKind; label: string | null; amount: string };

export type StoredFile = { storage: string; storageKey: string };

export type StatementRow = {
  employer: string | null;
  reference: string | null;
  paymentDate: Date | null;
  earningsTotal: string | null;
  deductionsTotal: string | null;
  netTotal: string | null;
  sourceName: string | null;
  lines: { position: number; code: string | null; description: string; quantity: string | null; amount: string; column: string }[];
};

/** O retrato de um mês excluído, para o desfazer: o formato é do adaptador. */
export type DeletedMonthBundle = { month: Date } & Record<string, unknown>;

export type PaymentHours = { hours50: string; hours75: string; hours100: string };

export interface IncomeRepository {
  monthExists(id: string): Promise<boolean>;
  /** Algum outro mês do usuário já é desta competência. */
  monthTaken(month: Date, exceptId?: string): Promise<boolean>;
  monthAt(month: Date): Promise<string | null>;
  month(id: string): Promise<{ id: string; month: Date } | null>;
  /** Lança `IncomeUniqueConflict`. */
  createMonth(id: string, month: Date, values: MonthValues): Promise<void>;
  /** Lança `IncomeUniqueConflict`. */
  updateMonth(id: string, month: Date, values: MonthValues): Promise<void>;
  replacePayslips(monthId: string, payslips: readonly PayslipRow[]): Promise<void>;
  replaceEntries(monthId: string, entries: readonly IncomeEntryRow[]): Promise<void>;
  linkDocuments(monthId: string, ids: readonly string[]): Promise<void>;
  removeDocuments(monthId: string, ids: readonly string[]): Promise<StoredFile[]>;

  statements(monthId: string): Promise<StoredStatement[]>;
  statementExists(id: string): Promise<boolean>;
  deleteStatements(ids: readonly string[], monthId?: string): Promise<number>;
  createStatement(monthId: string, statement: StatementRow, id?: string): Promise<string>;

  countPayments(paymentMonth: Date): Promise<number>;
  movePayments(from: Date, to: Date): Promise<void>;
  overtimeMonthAt(month: Date): Promise<string | null>;
  /** Apaga os pagamentos do holerite fora dos meses informados; devolve quantos. */
  deletePaymentsExcept(paymentMonth: Date, keepOvertimeMonthIds: readonly string[]): Promise<number>;
  savePayment(overtimeMonthId: string, paymentMonth: Date, hours: PaymentHours, note: string): Promise<void>;
  saveHourRecord(monthId: string, kind: HourKind, data: { paidHours: string; paidAmount: string; note: string }): Promise<void>;

  /** Exclui o mês com tudo dele e as horas que pagou; devolve o retrato e os arquivos, ou nulo. */
  deleteMonth(id: string): Promise<{ bundle: DeletedMonthBundle; files: StoredFile[] } | null>;
  restoreMonth(bundle: DeletedMonthBundle): Promise<void>;
}

export type IncomeUndoEntry = { userId: string; expiresAt: number; bundle: DeletedMonthBundle };

export interface IncomeUndoStore {
  save(entry: IncomeUndoEntry): string;
  read(token: string): IncomeUndoEntry | null;
  delete(token: string): void;
}

/** Apaga os arquivos dos anexos removidos, depois da transação. */
export interface StoredFileRemover {
  remove(files: readonly StoredFile[]): Promise<void>;
}
