import { partialGroups, tablesOfGroups, type BackupGroup } from "@/modules/backup/domain/backup-groups";
import { backupAreaOf, type BackupAreaKey } from "@/modules/backup/domain/full-backup-format";

// O que está marcado nos diálogos de exportar e importar (spec 145): as partes de cada área ou, na área sem divisão, a
// própria área. Marcar a área marca todas as partes que ela oferece. Sem dependências de tela nem de banco.

/** As partes que cada área oferece: as da área ou só as que o arquivo escolhido traz. Vazio: a área não se divide. */
export type Offer = { area: BackupAreaKey; groups: readonly BackupGroup[] };

export type Selection = ReadonlySet<string>;

const WHOLE = "*";
const idOf = (area: BackupAreaKey, group: string = WHOLE) => `${area}/${group}`;
const idsOf = ({ area, groups }: Offer) => (groups.length > 0 ? groups.map(({ key }) => idOf(area, key)) : [idOf(area)]);

/** Os grupos que o arquivo de uma área traz: os que ele declara, no parcial, ou todos os da área. */
export function groupsInFile(area: BackupAreaKey, file: unknown): readonly BackupGroup[] {
  const groups = backupAreaOf(area).groups;
  const declared = (file as { groups?: unknown } | null)?.groups;
  return Array.isArray(declared) ? groups.filter(({ key }) => declared.includes(key)) : groups;
}

export const selectAll = (offers: readonly Offer[]): Selection => new Set(offers.flatMap(idsOf));

export function areaState(selection: Selection, offer: Offer): "all" | "some" | "none" {
  const ids = idsOf(offer);
  const marked = ids.filter((id) => selection.has(id)).length;
  return marked === 0 ? "none" : marked === ids.length ? "all" : "some";
}

export const isGroupSelected = (selection: Selection, area: BackupAreaKey, group: string) => selection.has(idOf(area, group));

/** Marca a área toda ou, se já está toda marcada, a desmarca. */
export function toggleArea(selection: Selection, offer: Offer): Selection {
  const next = new Set(selection);
  const clear = areaState(selection, offer) === "all";
  for (const id of idsOf(offer)) {
    if (clear) next.delete(id);
    else next.add(id);
  }
  return next;
}

export function toggleGroup(selection: Selection, area: BackupAreaKey, group: string): Selection {
  const next = new Set(selection);
  const id = idOf(area, group);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** Os grupos marcados, para o pedido à rota da área; indefinido quando é a área inteira ou ela não se divide. */
export function chosenGroups(selection: Selection, area: BackupAreaKey): string[] | undefined {
  const { groups } = backupAreaOf(area);
  const partial = partialGroups(groups, groups.filter(({ key }) => isGroupSelected(selection, area, key)).map(({ key }) => key));
  return partial.length > 0 ? partial : undefined;
}

/** "Renda" ou, com só uma parte, "Renda (Horas extras)". */
export function describeArea(area: BackupAreaKey, groups?: readonly string[]): string {
  const { label, groups: all } = backupAreaOf(area);
  const names = groups ? all.filter(({ key }) => groups.includes(key)).map((group) => group.label) : [];
  return names.length > 0 ? `${label} (${names.join(", ")})` : label;
}

/** A tabela entra no que foi marcado? Na área inteira ou sem divisão, sempre. */
export function includesTable(area: BackupAreaKey, groups: readonly string[] | undefined, table: string): boolean {
  return groups === undefined || tablesOfGroups(backupAreaOf(area).groups, groups).has(table);
}
