import type { Direction, EntryStatus, SeriesKind } from "@/modules/family-expenses/domain/ledger";

// Portas de Gastos familiares (spec 142, F5). O repositório está preso ao usuário e à transação; o desfazer guarda os
// retratos por dez minutos, só para o dono.

/** O banco recusou por unicidade (id do pedido, nome da pessoa). */
export class FamilyUniqueConflict extends Error {}

export type EntryData = {
  contactId: string;
  competence: Date;
  description: string;
  direction: Direction;
  amount: string;
  status: EntryStatus;
};

export type EntrySnapshot = EntryData & { id: string; seriesId: string | null; installment: number | null; createdAt: Date };

export type SeriesSnapshot = {
  id: string;
  contactId: string;
  kind: SeriesKind;
  description: string;
  direction: Direction;
  amount: string;
  firstCompetence: Date;
  count: number;
  createdAt: Date;
};

export type SharedSeriesFields = { contactId: string; description: string; direction: Direction; amount: string };

export interface FamilyRepository {
  contactExists(id: string): Promise<boolean>;
  contactByKey(normalizedName: string): Promise<string | null>;
  createContact(name: string, normalizedName: string): Promise<string>;
  /** Devolve quantas achou; lança `FamilyUniqueConflict` com o nome de outra pessoa. */
  renameContact(id: string, name: string, normalizedName: string): Promise<number>;
  contactUsage(id: string): Promise<number>;
  deleteContact(id: string): Promise<number>;

  /** Lança `FamilyUniqueConflict` com o id repetido. */
  createEntry(id: string, data: EntryData): Promise<void>;
  /** Lança `FamilyUniqueConflict` com o id repetido. */
  createSeries(series: Omit<SeriesSnapshot, "createdAt">): Promise<void>;
  createSeriesEntries(seriesId: string, shared: SharedSeriesFields, entries: { competence: Date; installment: number }[]): Promise<void>;
  /** Quantos registros já usam o id do pedido (lançamento ou série). */
  requestRecorded(requestId: string): Promise<number>;
  updateEntry(id: string, data: EntryData): Promise<number>;

  /** Trava a série do usuário até o fim da transação; devolve se existe. */
  lockSeries(seriesId: string): Promise<boolean>;
  series(seriesId: string): Promise<{ firstCompetence: Date; count: number } | null>;
  seriesMembers(seriesId: string): Promise<{ id: string; installment: number | null; status: EntryStatus }[]>;
  updateSeries(seriesId: string, data: SharedSeriesFields & { kind: SeriesKind; firstCompetence: Date; count: number }): Promise<void>;
  deletePendingMembers(seriesId: string, ids: readonly string[]): Promise<void>;
  updatePendingMember(seriesId: string, id: string, data: SharedSeriesFields & { competence: Date }): Promise<void>;

  entriesToDelete(where: { ids: string[] } | { seriesId: string }): Promise<EntrySnapshot[]>;
  deleteEntries(ids: readonly string[]): Promise<void>;
  /** Séries entre as informadas que ficaram sem lançamentos. */
  emptiedSeries(ids: readonly string[]): Promise<SeriesSnapshot[]>;
  deleteSeries(ids: readonly string[]): Promise<void>;
  restore(series: SeriesSnapshot[], entries: EntrySnapshot[]): Promise<void>;
  /** Muda o status dos lançamentos que estão em `from`; devolve quantos mudou. */
  setStatus(ids: readonly string[], from: EntryStatus, to: EntryStatus): Promise<number>;
}

export type FamilyUndoEntry =
  | { kind: "delete"; userId: string; expiresAt: number; entries: EntrySnapshot[]; series: SeriesSnapshot[] }
  | { kind: "settle"; userId: string; expiresAt: number; ids: string[] }
  | { kind: "reopen"; userId: string; expiresAt: number; ids: string[] };

export interface FamilyUndoStore {
  save(entry: FamilyUndoEntry): string;
  read(token: string): FamilyUndoEntry | null;
  delete(token: string): void;
}
