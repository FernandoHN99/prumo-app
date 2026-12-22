import type { BackupAreaKey } from "@/modules/backup/domain/full-backup-format";

// Os arquivos que acompanham o backup (spec 138): as fotos e os PDFs da Dieta e os holerites de Renda. O JSON de cada área
// traz só os dados deles; com arquivos, o backup é um .zip com `backup.json` e cada arquivo numa pasta da área, com um nome
// legível que termina no id, que é o que liga o arquivo ao dado na volta. Sem dependências de banco.

export const BACKUP_JSON_NAME = "backup.json";

export type BackupFileKind = "photo" | "plan" | "document";
export type BackupFileArea = Extract<BackupAreaKey, "diet" | "income">;

/** Quantos arquivos os dados de uma tabela citam, para a tela dizer antes de exportar (spec 145). */
export type BackupFileTotal = { area: BackupFileArea; table: string; count: number; bytes: number };

/** A tabela de onde sai cada tipo de arquivo: diz de que parte da área ele é. */
export const TABLE_OF_FILE: Record<BackupFileKind, string> = { photo: "dietPhotos", plan: "dietPlans", document: "incomeDocuments" };

export type BackupFileRef = {
  area: BackupFileArea;
  kind: BackupFileKind;
  id: string;
  contentType: string;
  /** Tamanho informado no backup, para saber se o que está guardado é o mesmo arquivo. */
  bytes: number;
  /** Caminho dentro do .zip. */
  path: string;
  /** Rota que devolve o arquivo ao dono. */
  url: string;
};

type Row = Record<string, unknown>;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf" };
const POSES: Record<string, string> = { FRONT: "frente", LEFT: "perfil-esquerdo", BACK: "costas", RIGHT: "perfil-direito", OTHER: "outra" };

function rowsOf(file: unknown, table: string): Row[] {
  const tables = (file as { tables?: Record<string, unknown> } | null)?.tables;
  const rows = tables && typeof tables === "object" ? tables[table] : null;
  return Array.isArray(rows) ? rows.filter((row): row is Row => typeof row === "object" && row !== null && typeof (row as Row).id === "string" && UUID.test((row as Row).id as string)) : [];
}

/** Nome de arquivo que todo sistema aceita. */
const slug = (value: unknown) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\.pdf$/i, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "arquivo";

/** Os arquivos que o JSON de uma área cita; as áreas sem arquivo não têm nenhum. */
export function filesOfArea(area: BackupAreaKey, file: unknown): BackupFileRef[] {
  if (area === "diet") {
    return [
      ...rowsOf(file, "dietPhotos").map((row): BackupFileRef => {
        const contentType = String(row.contentType);
        return {
          area,
          kind: "photo",
          id: row.id as string,
          contentType,
          bytes: Number(row.bytes),
          path: `dieta/fotos/${slug(row.takenOn)}-${POSES[String(row.pose)] ?? "outra"}-${row.id}.${EXTENSIONS[contentType] ?? "bin"}`,
          url: `/api/dieta/fotos/${row.id}`,
        };
      }),
      ...rowsOf(file, "dietPlans")
        .filter((row) => typeof row.fileName === "string")
        .map((row): BackupFileRef => ({ area, kind: "plan", id: row.id as string, contentType: "application/pdf", bytes: Number(row.fileBytes), path: `dieta/pdfs/${slug(row.label)}-${row.id}.pdf`, url: `/api/dieta/planos/${row.id}/arquivo` })),
    ];
  }

  if (area === "income") {
    return rowsOf(file, "incomeDocuments").map((row): BackupFileRef => ({ area, kind: "document", id: row.id as string, contentType: "application/pdf", bytes: Number(row.sizeBytes), path: `renda/holerites/${slug(row.name)}-${row.id}.pdf`, url: `/api/recebimentos/documentos/${row.id}` }));
  }

  return [];
}

/** Onde está o JSON: na raiz ou dentro de uma pasta, se alguém descompactou e compactou de novo. */
export function findBackupJson<T extends { name: string }>(entries: readonly T[]): T | null {
  return entries.find((entry) => !entry.name.startsWith("__MACOSX/") && entry.name.split("/").at(-1) === BACKUP_JSON_NAME) ?? null;
}

/** Os arquivos do zip pelo id que encerra o nome. */
export function indexById<T extends { name: string }>(entries: readonly T[]): Map<string, T> {
  const index = new Map<string, T>();

  for (const entry of entries) {
    const id = entry.name.startsWith("__MACOSX/") ? null : /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.[a-z0-9]+$/i.exec(entry.name);
    if (id) index.set(id[1].toLowerCase(), entry);
  }

  return index;
}
