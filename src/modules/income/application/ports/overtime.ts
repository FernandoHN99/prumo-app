import type { DayType, OvertimeRule } from "@/modules/income/domain/overtime";

// Portas das horas extras (spec 142, F5): o mês de trabalho, os dias da folha, os pagamentos e as versões da regra.
// Preso ao usuário e à transação; valores já no formato de gravação.

/** O banco recusou por unicidade (mês de trabalho já declarado). */
export class OvertimeUniqueConflict extends Error {}

export type OvertimeMonthRef = { id: string; shortfallHours: string };
export type OvertimeMonthData = Record<string, unknown> & { month: Date };
export type PaymentRow = { id: string; paymentMonth: Date; hours50: string; hours75: string; hours100: string; note: string | null; createdAt?: Date };
export type RuleRow = Record<string, unknown>;
/** O retrato de um mês excluído, para o desfazer: o formato é do adaptador. */
export type DeletedOvertimeMonth = { month: Date } & Record<string, unknown>;

export interface OvertimeRepository {
  monthById(id: string): Promise<OvertimeMonthRef | null>;
  monthAt(month: Date): Promise<OvertimeMonthRef | null>;
  monthTaken(month: Date, exceptId?: string): Promise<boolean>;
  dayDate(dayId: string, monthId: string): Promise<Date | null>;
  setDayType(dayId: string, dayType: DayType, manualType: boolean): Promise<void>;
  days(monthId: string): Promise<{ date: Date; hours: string; dayType: DayType }[]>;
  rules(): Promise<OvertimeRule[]>;
  /** Lança `OvertimeUniqueConflict`. */
  saveMonth(id: string, data: OvertimeMonthData, exists: boolean): Promise<void>;
  paymentsCreatedAt(monthId: string): Promise<Map<string, Date>>;
  replacePayments(monthId: string, payments: readonly PaymentRow[]): Promise<void>;
  deleteMonth(id: string): Promise<DeletedOvertimeMonth | null>;
  restoreMonth(bundle: DeletedOvertimeMonth): Promise<void>;
  replaceRules(rules: readonly RuleRow[]): Promise<void>;
  /** Refaz os totais dos meses importados pelos dias (a jornada pode ter mudado). */
  recomputeImported(): Promise<void>;
}

export type OvertimeUndoEntry = { userId: string; expiresAt: number; bundle: DeletedOvertimeMonth };

export interface OvertimeUndoStore {
  save(entry: OvertimeUndoEntry): string;
  read(token: string): OvertimeUndoEntry | null;
  delete(token: string): void;
}
