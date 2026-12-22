// Grupos dentro de uma área do backup (spec 145): partes que se exportam e se restauram sozinhas, porque nenhuma tabela de
// um grupo aponta para uma tabela de outro (`tests/unit/backup-groups.test.ts` confere pelo schema). O arquivo com só alguns
// grupos leva `groups` e uma versão própria, para um app anterior recusá-lo em vez de tratar o resto como vazio. O arquivo
// com a área inteira não muda. Sem dependências de banco.

export type BackupGroup<Table extends string = string> = {
  key: string;
  label: string;
  tables: readonly Table[];
};

export type GroupChoice =
  | {
      ok: true;
      /** Os grupos que o arquivo traz. */
      inFile: readonly string[];
      /** Os que serão restaurados: os pedidos ou, sem pedido, todos os do arquivo. */
      chosen: readonly string[];
    }
  | { ok: false; message: string };

const sameOrder = (groups: readonly BackupGroup[], keys: readonly string[]) => groups.filter(({ key }) => keys.includes(key)).map(({ key }) => key);

/** Uma lista de grupos conhecidos, sem repetir, na ordem da área; nula se vier vazia ou com algo que a área não tem. */
function readGroups(groups: readonly BackupGroup[], value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || new Set(value).size !== value.length) return null;
  return value.every((key) => groups.some((group) => group.key === key)) ? sameOrder(groups, value as string[]) : null;
}

/**
 * O que restaurar, pelo que o arquivo declara (`declared`, o campo `groups`) e pelo que foi pedido. `partial`: a versão do
 * arquivo é a dos arquivos parciais, a única que declara grupos.
 */
export function chooseGroups(groups: readonly BackupGroup[], { declared, partial, requested }: { declared: unknown; partial: boolean; requested?: unknown }): GroupChoice {
  if (partial !== (declared !== undefined)) return { ok: false, message: "O backup não diz direito quais partes da área ele traz." };

  const inFile = partial ? readGroups(groups, declared) : groups.map(({ key }) => key);
  if (!inFile) return { ok: false, message: "O backup traz uma parte que esta área não conhece." };
  if (requested === undefined) return { ok: true, inFile, chosen: inFile };

  const chosen = readGroups(groups, requested);
  if (!chosen) return { ok: false, message: "Escolha pelo menos uma parte da área, entre as que ela tem." };

  const absent = groups.find(({ key }) => chosen.includes(key) && !inFile.includes(key));
  return absent ? { ok: false, message: `O backup não traz ${absent.label}.` } : { ok: true, inFile, chosen };
}

/** As tabelas dos grupos. */
export function tablesOfGroups<Table extends string>(groups: readonly BackupGroup<Table>[], keys: readonly string[]): ReadonlySet<Table> {
  return new Set(groups.filter(({ key }) => keys.includes(key)).flatMap(({ tables }) => tables));
}

/** Uma tabela no arquivo parcial que nenhum grupo declarado traz; indefinido quando está tudo certo. */
export function undeclaredTable(groups: readonly BackupGroup[], inFile: readonly string[], tables: object): string | undefined {
  const declared = tablesOfGroups(groups, inFile);
  return Object.keys(tables).find((key) => !declared.has(key));
}

/** Uma tabela de fora dos grupos trocados que ficou com menos linhas do que tinha; indefinido quando o resto está intacto. */
export function shrunkTable<Table extends string>(before: Readonly<Record<Table, number>>, after: Readonly<Record<Table, number>>, replaced: ReadonlySet<Table>): Table | undefined {
  return (Object.keys(before) as Table[]).find((key) => !replaced.has(key) && after[key] < before[key]);
}

/** O que o histórico e o arquivo guardam: vazio quando é a área inteira. */
export function partialGroups(groups: readonly BackupGroup[], keys: readonly string[]): string[] {
  return groups.every(({ key }) => keys.includes(key)) ? [] : sameOrder(groups, keys);
}

/**
 * Os grupos pedidos ao exportar, do endereço (`?grupos=a,b`): indefinido é a área inteira; nulo, um pedido inválido.
 */
export function requestedGroups(groups: readonly BackupGroup[], url: string): string[] | undefined | null {
  const value = new URL(url).searchParams.get("grupos");
  return value === null ? undefined : readGroups(groups, value.split(","));
}
