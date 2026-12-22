import { BACKUP_AREAS } from "@/modules/backup/domain/full-backup-format";

// Histórico de importações de backup (spec 112): cada importação do arquivo é uma
// linha-mãe, e as áreas restauradas nela ficam embaixo. A tabela guarda uma linha
// por área (`backup_import_logs`), ligadas pelo `groupId`; uma área nova com backup
// entra aqui só pelo descritor `BACKUP_AREAS`. Sem dependências de banco.

export type ImportLogRow = {
  groupId: string;
  /** Chave da área: `investments`, `familyExpenses`, `income`... */
  area: string;
  importedAt: Date;
  /** Quando o arquivo restaurado foi exportado. */
  exportedAt: Date;
  formatVersion: number;
  /** As partes restauradas (spec 145); vazio: a área inteira. */
  groups?: readonly string[];
};

export type ImportGroup = {
  id: string;
  /** ISO: o primeiro instante da importação. */
  importedAt: string;
  /** ISO: a primeira exportação entre os arquivos das áreas. */
  exportedAt: string;
  areas: { area: string; formatVersion: number; groups: readonly string[] }[];
};

const AREA_ORDER = BACKUP_AREAS.map((area) => area.key as string);

/** O nome da área, com as partes restauradas entre parênteses; uma chave que o app não conhece aparece como está. */
export function importAreaLabel(area: string, groups: readonly string[] = []) {
  const known = BACKUP_AREAS.find((candidate) => candidate.key === area);
  const names = groups.map((key) => known?.groups.find((group) => group.key === key)?.label ?? key);
  return `${known?.label ?? area}${names.length > 0 ? ` (${names.join(", ")})` : ""}`;
}

function areaRank(area: string) {
  const index = AREA_ORDER.indexOf(area);
  return index === -1 ? AREA_ORDER.length : index;
}

/** Junta as linhas por importação, da mais recente à mais antiga, até `limit` importações. */
export function groupImports(rows: readonly ImportLogRow[], limit = 12): ImportGroup[] {
  const byGroup = new Map<string, ImportLogRow[]>();

  for (const entry of rows) {
    byGroup.set(entry.groupId, [...(byGroup.get(entry.groupId) ?? []), entry]);
  }

  return [...byGroup.entries()]
    .map(([id, entries]): ImportGroup => ({
      id,
      importedAt: new Date(Math.min(...entries.map((entry) => entry.importedAt.getTime()))).toISOString(),
      exportedAt: new Date(Math.min(...entries.map((entry) => entry.exportedAt.getTime()))).toISOString(),
      areas: entries
        .map((entry) => ({ area: entry.area, formatVersion: entry.formatVersion, groups: entry.groups ?? [] }))
        .sort((a, b) => areaRank(a.area) - areaRank(b.area) || a.area.localeCompare(b.area)),
    }))
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt))
    .slice(0, limit);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * O id que o navegador manda para ligar as áreas de uma importação. Só vale um UUID; qualquer outra coisa
 * é ignorada, e a restauração vira uma importação só.
 */
export function parseImportId(value: unknown): string | undefined {
  return typeof value === "string" && UUID.test(value) ? value : undefined;
}
