// Armazenamento privado dos arquivos originais (spec 103). O banco guarda só os
// dados do documento; o arquivo fica atrás desta interface (disco no
// desenvolvimento, Cloudflare R2 em produção), sem acesso público: quem lê é
// uma rota autenticada que confere o dono.

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageError";
  }
}

export interface FileStorage {
  readonly kind: "disk" | "r2";
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Grava só se o caminho está livre, sem intervalo entre conferir e gravar; falso se já havia arquivo. */
  create(key: string, bytes: Uint8Array, contentType: string): Promise<boolean>;
  /** Nulo se o arquivo não existe. */
  get(key: string): Promise<Uint8Array | null>;
  /** O tamanho em bytes, sem baixar o arquivo; nulo se ele não existe. */
  size(key: string): Promise<number | null>;
  /** Apagar o que não existe não é erro. */
  delete(key: string): Promise<void>;
}

/** Caminho no armazenamento: letras, números, hífen, sublinhado, ponto e barra, sem subir de pasta. */
export function isStorageKey(key: string) {
  return /^[A-Za-z0-9._\-/]{1,200}$/.test(key) && !key.split("/").some((part) => part === ".." || part === "." || part === "");
}

export function assertStorageKey(key: string) {
  if (!isStorageKey(key)) {
    throw new StorageError("Caminho de arquivo inválido.");
  }
}

/** O primeiro dos caminhos que existe no armazenamento, com o tamanho; nulo se nenhum existe. */
export async function firstStored(storage: FileStorage | null, keys: readonly (string | null | undefined)[]): Promise<{ key: string; bytes: number } | null> {
  for (const key of storage ? new Set(keys) : []) {
    const bytes = key ? await storage!.size(key) : null;
    if (key && bytes !== null) return { key, bytes };
  }

  return null;
}

/** Roda em grupos, para conferir centenas de arquivos sem abrir centenas de conexões. */
export async function inBatches<T, R>(list: readonly T[], run: (item: T) => Promise<R>, size = 20): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < list.length; start += size) results.push(...(await Promise.all(list.slice(start, start + size).map(run))));
  return results;
}
