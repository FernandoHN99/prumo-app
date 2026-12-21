import type { Competence } from "@/lib/competence";
import type { IsoDate } from "@/modules/income/domain/income";
import type { OvertimeMonth } from "@/modules/income/domain/entities/overtime-month";
import type { DayType, Hours, OvertimeRule } from "@/modules/income/domain/overtime";
import type { RuleInput } from "@/modules/income/domain/overtime-edit-rules";

// Portas das horas extras (spec 142, F5; entidades desde a F7): o mês de trabalho como agregado com os pagamentos, os
// dias da folha e as versões da regra. Preso ao usuário e à transação. Tudo no formato do domínio (competências,
// datas ISO, horas em centésimos); a tradução para o banco é do mapper do adaptador.

/** O banco recusou por unicidade (mês de trabalho já declarado). */
export class OvertimeUniqueConflict extends Error {}

/** O retrato de um mês excluído, para o desfazer: o formato é do adaptador. */
export type DeletedOvertimeMonth = { month: Competence } & Record<string, unknown>;

export type SheetDay = { date: IsoDate; hours: Hours; dayType: DayType };

export interface OvertimeRepository {
  /** O mês com os pagamentos. */
  findById(id: string): Promise<OvertimeMonth | null>;
  findAt(month: Competence): Promise<OvertimeMonth | null>;
  monthTaken(month: Competence, exceptId?: string): Promise<boolean>;
  /** Lança `OvertimeUniqueConflict`. */
  create(month: OvertimeMonth): Promise<void>;
  /** Grava a declaração e, se foram trocados, os pagamentos. Lança `OvertimeUniqueConflict`. */
  save(month: OvertimeMonth): Promise<void>;

  dayDate(dayId: string, monthId: string): Promise<IsoDate | null>;
  setDayType(dayId: string, dayType: DayType, manualType: boolean): Promise<void>;
  days(monthId: string): Promise<SheetDay[]>;

  rules(): Promise<OvertimeRule[]>;
  replaceRules(rules: readonly RuleInput[]): Promise<void>;
  /** Refaz os totais dos meses importados pelos dias (a jornada pode ter mudado). */
  recomputeImported(): Promise<void>;

  deleteMonth(id: string): Promise<DeletedOvertimeMonth | null>;
  restoreMonth(bundle: DeletedOvertimeMonth): Promise<void>;
}

export type OvertimeUndoEntry = { userId: string; expiresAt: number; bundle: DeletedOvertimeMonth };

export interface OvertimeUndoStore {
  save(entry: OvertimeUndoEntry): string;
  read(token: string): OvertimeUndoEntry | null;
  delete(token: string): void;
}
