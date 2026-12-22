import type { BackupFileRef } from "@/modules/backup/domain/backup-files";
import type { ZipEntry } from "@/modules/backup/domain/zip";
import type { BackupArea } from "@/modules/backup/domain/full-backup-format";

// Chamadas do backup único às rotas de cada área (spec 112). Cada área segue com
// a rota, a concessão e a transação dela; aqui só se fala com elas, uma por vez,
// para nenhum pedido passar do limite de corpo das funções da Vercel.

const UNREACHABLE = "Não foi possível falar com o aplicativo. Tente de novo.";

type RestoreBody =
  | { state: "checked"; preview: unknown }
  | { state: "restored"; counts: Record<string, number> }
  | { state: "invalid"; message: string };

export type ExportResult = { ok: true; file: unknown } | { ok: false; message: string };
export type CheckResult = { ok: true; preview: unknown } | { ok: false; message: string };
export type RestoreResult = { ok: true; counts: Record<string, number> } | { ok: false; message: string };

/** Baixa o arquivo próprio da área, como o link de antes; com `groups`, só estas partes dela (spec 145). */
export async function exportArea(area: BackupArea, groups?: readonly string[]): Promise<ExportResult> {
  try {
    const response = await fetch(groups ? `${area.exportUrl}?grupos=${groups.join(",")}` : area.exportUrl, { cache: "no-store" });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      return { ok: false, message: body?.message ?? `Não foi possível exportar ${area.label}.` };
    }

    return { ok: true, file: await response.json() };
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
}

/** `groups`: as partes da área a trocar; sem elas, tudo o que o arquivo traz. */
type RestoreOptions = { importId?: string; groups?: readonly string[] };

async function postRestore(area: BackupArea, mode: "check" | "apply", backup: unknown, options: RestoreOptions = {}): Promise<RestoreBody> {
  try {
    const response = await fetch(area.restoreUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode, backup, ...options }),
    });
    return (await response.json()) as RestoreBody;
  } catch {
    return { state: "invalid", message: UNREACHABLE };
  }
}

/** Confere o arquivo da área sem gravar e devolve o resumo "hoje × no backup". */
export async function checkArea(area: BackupArea, backup: unknown): Promise<CheckResult> {
  const result = await postRestore(area, "check", backup);

  if (result.state === "checked") {
    return { ok: true, preview: result.preview };
  }

  return { ok: false, message: result.state === "invalid" ? result.message : "Resposta inesperada do aplicativo." };
}

/**
 * Substitui os dados da área pelos do arquivo (a rota faz tudo numa transação). O `importId` é o
 * mesmo em todas as áreas de uma importação, para o histórico juntá-las.
 */
export async function restoreArea(area: BackupArea, backup: unknown, options: RestoreOptions = {}): Promise<RestoreResult> {
  const result = await postRestore(area, "apply", backup, options);

  if (result.state === "restored") {
    return { ok: true, counts: result.counts };
  }

  return { ok: false, message: result.state === "invalid" ? result.message : "Resposta inesperada do aplicativo." };
}

// Fotos e PDFs (spec 138): vão e voltam um a um, pelo mesmo motivo, alguns ao mesmo tempo.

const PARALLEL = 6;
const ATTEMPTS = 3;

export type Progress = (done: number, total: number) => void;

async function inParallel<T>(list: readonly T[], run: (item: T) => Promise<void>, onProgress: Progress) {
  let next = 0;
  let done = 0;
  onProgress(0, list.length);
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, list.length) }, async () => {
      while (next < list.length) {
        const item = list[next++];
        await run(item);
        onProgress(++done, list.length);
      }
    }),
  );
}

/** Repete o pedido que falhou por conexão ou pelo servidor; o erro do pedido em si (4xx) volta na hora. */
async function request(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, init).catch(() => null);
    if (response && response.status < 500) return response;
    if (attempt === ATTEMPTS) throw new Error(UNREACHABLE);
    await new Promise((resolve) => setTimeout(resolve, attempt * 800));
  }
}

const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export type DownloadedFiles = { files: { ref: BackupFileRef; data: Blob }[]; missing: BackupFileRef[] };

/** Baixa as fotos e os PDFs. O que o app não acha volta em `missing`, para o usuário saber que ficou de fora. */
export async function downloadFiles(refs: readonly BackupFileRef[], onProgress: Progress): Promise<DownloadedFiles> {
  const files: DownloadedFiles["files"] = [];
  const missing: BackupFileRef[] = [];

  await inParallel(
    refs,
    async (ref) => {
      const response = await request(ref.url, { cache: "no-store" });
      if (response.status === 404) missing.push(ref);
      else if (!response.ok) throw new Error("Não foi possível ler uma das fotos ou PDFs.");
      else files.push({ ref, data: await response.blob() });
    },
    onProgress,
  );

  return { files, missing };
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(text);
}

/** Guarda na conta os arquivos do backup que faltam nela, antes de restaurar os dados da área. */
export async function uploadFiles(refs: readonly BackupFileRef[], entries: ReadonlyMap<string, ZipEntry>, onProgress: Progress): Promise<void> {
  const present = refs.filter((ref) => entries.has(ref.id.toLowerCase()));
  if (present.length === 0) return;

  const { area } = present[0];
  const check = await request("/api/backup/arquivos", postJson({ mode: "check", area, files: present.map(({ kind, id, contentType, bytes }) => ({ kind, id, contentType, bytes })) }));
  const body = (await check.json().catch(() => null)) as { missing?: string[]; message?: string } | null;
  if (!check.ok || !body?.missing) throw new Error(body?.message ?? UNREACHABLE);

  const wanted = new Set(body.missing);
  await inParallel(
    present.filter((ref) => wanted.has(ref.id.toLowerCase())),
    async (ref) => {
      const data = toBase64(await entries.get(ref.id.toLowerCase())!.read());
      const response = await request("/api/backup/arquivos", postJson({ mode: "store", area, kind: ref.kind, id: ref.id, data }));
      if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { message?: string } | null)?.message ?? "Não foi possível guardar uma das fotos ou PDFs.");
    },
    onProgress,
  );
}
