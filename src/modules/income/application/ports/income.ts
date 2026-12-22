import type { Competence } from "@/lib/competence";
import type { Cents } from "@/lib/money";
import type { IncomeMonth } from "@/modules/income/domain/entities/income-month";
import type { HourKind } from "@/modules/income/domain/income-hours";
import type { Hours, OvertimePayKind } from "@/modules/income/domain/overtime";
import type { PayslipStatement, StoredStatement } from "@/modules/income/domain/payslip-statement";

// Portas de Renda (spec 142, F5; agregado desde a F7): o mês de dinheiro como agregado com holerites e entradas, e o
// que grava junto com ciclo próprio (anexos, transcrição, horas pagas). Preso ao usuário e à transação. Tudo no formato
// do domínio (competências, datas ISO, centavos, centésimos de hora); a tradução para o banco é do mapper do adaptador.

/** O banco recusou por unicidade (id do pedido, mês já lançado). */
export class IncomeUniqueConflict extends Error {}

export type StoredFile = { storage: string; storageKey: string };

/** O retrato de um mês excluído, para o desfazer: o formato é do adaptador. */
export type DeletedMonthBundle = { month: Competence } & Record<string, unknown>;

export interface IncomeRepository {
  exists(id: string): Promise<boolean>;
  /** O mês com os holerites e as entradas. */
  findById(id: string): Promise<IncomeMonth | null>;
  /** Algum outro mês do usuário já é desta competência. */
  monthTaken(month: Competence, exceptId?: string): Promise<boolean>;
  monthAt(month: Competence): Promise<string | null>;
  /** Lança `IncomeUniqueConflict`. */
  create(month: IncomeMonth): Promise<void>;
  /** Grava competência, gastos e, se foram trocados, holerites e entradas. Lança `IncomeUniqueConflict`. */
  save(month: IncomeMonth): Promise<void>;

  /** Liga os PDFs sem mês (ou já deste mês) e devolve quantos ficaram no mês. */
  linkDocuments(monthId: string, ids: readonly string[]): Promise<number>;
  removeDocuments(monthId: string, ids: readonly string[]): Promise<StoredFile[]>;

  statements(monthId: string): Promise<StoredStatement[]>;
  statementExists(id: string): Promise<boolean>;
  deleteStatements(ids: readonly string[], monthId?: string): Promise<number>;
  createStatement(monthId: string, statement: PayslipStatement, id?: string): Promise<string>;

  countPayments(paymentMonth: Competence): Promise<number>;
  movePayments(from: Competence, to: Competence): Promise<void>;
  overtimeMonthAt(month: Competence): Promise<string | null>;
  /** Apaga os pagamentos do holerite fora dos meses informados; devolve quantos. */
  deletePaymentsExcept(paymentMonth: Competence, keepOvertimeMonthIds: readonly string[]): Promise<number>;
  savePayment(overtimeMonthId: string, paymentMonth: Competence, hours: Record<OvertimePayKind, Hours>, note: string): Promise<void>;
  saveHourRecord(monthId: string, kind: HourKind, data: { paidHours: Hours; paidAmount: Cents; note: string }): Promise<void>;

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
