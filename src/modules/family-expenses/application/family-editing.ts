import type { Either } from "@/core/either";
import { getFamilyContext } from "@/modules/family-expenses/application/family-db";
import type { EntryFields, NewEntryInput } from "@/modules/family-expenses/application/use-cases/family-editing";
import { familyDependencies, familyUseCases } from "@/modules/family-expenses/composition/family";
import type { FamilyEditError } from "@/modules/family-expenses/domain/family-rules";
import type { EntryStatus, SeriesKind } from "@/modules/family-expenses/domain/ledger";

// Gravações de Gastos familiares (specs 082 e 083). Desde a F5 da spec 142 a regra está nos casos de uso de
// `application/use-cases/family-editing.ts`; aqui ficam as entradas da tela e do MCP, com o cliente da área
// (concessão conferida, usuário da sessão). Um erro esperado vira `FamilyEditError`, como sempre.

export { FamilyEditError } from "@/modules/family-expenses/domain/family-rules";
export type { ContactRef, EntryFields, NewEntryInput } from "@/modules/family-expenses/application/use-cases/family-editing";

async function familyActions() {
  return familyUseCases(familyDependencies(await getFamilyContext()));
}

function unwrap<T>(result: Either<FamilyEditError, T>): T {
  if (result.isLeft()) {
    throw result.value;
  }
  return result.value;
}

/** Inclui um lançamento ou uma série; repetir o pedido não duplica. */
export async function createEntry(input: NewEntryInput): Promise<{ created: number; repeated: boolean }> {
  return unwrap(await (await familyActions()).createEntry.execute(input));
}

/** Edita um lançamento só, mesmo dentro de uma série. */
export async function updateEntry(id: string, fields: EntryFields & { status: EntryStatus }) {
  unwrap(await (await familyActions()).updateEntry.execute(id, fields));
}

/** Edita a série toda (spec 083). */
export async function updateSeries(seriesId: string, request: EntryFields & { kind: SeriesKind; count: number }) {
  return unwrap(await (await familyActions()).updateSeries.execute(seriesId, request));
}

/** Exclui lançamentos, ou os pendentes de uma série; devolve o token do desfazer. */
export async function deleteEntries(input: { ids: string[] } | { seriesId: string }) {
  return unwrap(await (await familyActions()).deleteEntries.execute(input));
}

/** Acerta (NOK → OK) exatamente os lançamentos escolhidos, num lote atômico. */
export async function settleEntries(ids: string[]) {
  return unwrap(await (await familyActions()).settleEntries.execute(ids));
}

/** Volta um acerto a pendente. */
export async function reopenEntry(id: string) {
  return unwrap(await (await familyActions()).reopenEntry.execute(id));
}

/** Desfaz uma exclusão, um acerto ou uma reversão recente do mesmo usuário. */
export async function undoFamilyChange(token: string) {
  unwrap(await (await familyActions()).undo.execute(token));
}

/** Renomeia uma pessoa; o nome continua único entre as pessoas do usuário. */
export async function renameContact(id: string, name: string) {
  unwrap(await (await familyActions()).renameContact.execute(id, name));
}

/** Inclui uma pessoa sem lançamentos, como "Outros". */
export async function createContact(name: string) {
  return unwrap(await (await familyActions()).createContact.execute(name));
}

/** Remove uma pessoa sem lançamentos; com lançamentos, recusa. */
export async function deleteContact(id: string) {
  unwrap(await (await familyActions()).deleteContact.execute(id));
}
