"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  ArchiveIcon,
  CircleNotchIcon,
  ClockCounterClockwiseIcon,
  DownloadSimpleIcon,
  UploadSimpleIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";

import { randomId } from "@/lib/random-id";
import { showAppToast } from "@/components/product/app-toaster";
import { LocalDateTime } from "@/components/product/local-time";
import { importAreaLabel, type ImportGroup } from "@/modules/backup/domain/import-history";
import { BACKUP_JSON_NAME, filesOfArea, findBackupJson, indexById } from "@/modules/backup/domain/backup-files";
import { createZip, isZip, readZip, ZipError, type ZipEntry } from "@/modules/backup/domain/zip";
import { checkArea, downloadFiles, exportArea, restoreArea, uploadFiles, type Progress } from "@/modules/backup/ui/backup-client";
import {
  BACKUP_AREAS,
  backupAreaOf,
  buildFullBackup,
  fullBackupFileName,
  readBackupFile,
  type BackupAreaKey,
  type BackupAreas,
} from "@/modules/backup/domain/full-backup-format";
import { describeRestored, summarizePreview, type AreaSummary } from "@/modules/backup/ui/backup-summary";
import { backdropClass, primaryButtonClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";
import { formatRefreshDateTime } from "@/modules/quotes/presentation/refresh-time";

// Backup único da Configuração (spec 112): exporta num arquivo só as áreas que o
// usuário marcar e importa o arquivo completo ou o de uma área (os de antes).
// Cada área é conferida e restaurada pela rota dela; a importação confere todas
// as áreas do arquivo antes de gravar qualquer uma e só substitui o que o usuário
// deixar marcado, depois da confirmação. Com fotos ou PDFs, o arquivo é um .zip com o
// JSON e eles (spec 138), montado e lido no navegador; a importação guarda antes os
// arquivos que faltam na conta e só então troca os dados.

type Ready = { area: BackupAreaKey; status: "ready"; file: unknown; summary: AreaSummary };
type Blocked = { area: BackupAreaKey; status: "blocked"; message: string };
type Entry = Ready | Blocked;

type Pending = { entries: Entry[]; exportedAt: string | null; /** Fotos e PDFs do .zip, pelo id. */ files: ReadonlyMap<string, ZipEntry> };

const NO_FILES: ReadonlyMap<string, ZipEntry> = new Map();

/** O que o backup traz de fotos e PDFs de uma área, em uma frase; sem todos eles, o aviso de quantos faltam. */
function filesNote(entry: Ready, files: ReadonlyMap<string, ZipEntry>): string[] {
  const refs = filesOfArea(entry.area, entry.file);
  const included = refs.filter((ref) => files.has(ref.id.toLowerCase())).length;
  if (refs.length === 0) return [];
  if (included === 0) return entry.summary.fileWarnings;
  const text = `${included === 1 ? "1 foto ou PDF vai" : `${included} fotos e PDFs vão`} junto com os dados.`;
  return included === refs.length ? [text] : [text, `${refs.length - included} não ${refs.length - included === 1 ? "está" : "estão"} neste backup.`];
}


const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(520px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

const AREA_ORDER = BACKUP_AREAS.map((area) => area.key);
const subscribeNothing = () => () => {};

function joinLabels(keys: readonly BackupAreaKey[]) {
  const labels = keys.map((key) => backupAreaOf(key).label);
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} e ${labels.at(-1)}` : (labels[0] ?? "");
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Um .zip grande demora a ser gravado: o endereço fica vivo por um tempo.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * `areas`: as áreas que o usuário pode usar (Investimentos e as com concessão).
 * `history`: as importações anteriores, da mais recente à mais antiga, cada uma com as áreas que restaurou.
 */
export function BackupSection({ areas, history }: { areas: BackupAreaKey[]; history: ImportGroup[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const [selected, setSelected] = useState<ReadonlySet<BackupAreaKey>>(() => new Set(areas));
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** "Fotos e PDFs: 40 de 157", enquanto vão ou voltam. */
  const [progress, setProgress] = useState<string | null>(null);
  // As conferências continuam montadas enquanto o diálogo anima a saída.
  const [pending, setPending] = useState<Pending | null>(null);
  const [include, setInclude] = useState<ReadonlySet<BackupAreaKey>>(new Set());
  const [dialogOpen, setDialogOpen] = useState(false);

  const available = AREA_ORDER.filter((key) => areas.includes(key));
  const busy = exporting || checking || restoring;

  function toggle(current: ReadonlySet<BackupAreaKey>, key: BackupAreaKey) {
    const next = new Set(current);

    if (!next.delete(key)) {
      next.add(key);
    }

    return next;
  }

  const showProgress: Progress = (done, total) => setProgress(total > 0 ? `${done} de ${total} fotos e PDFs` : null);

  async function exportBackup() {
    const keys = available.filter((key) => selected.has(key));

    if (keys.length === 0) {
      return;
    }

    setError(null);
    setExporting(true);
    const failure = await buildAndDownload(keys).catch((reason: unknown) => (reason instanceof Error ? reason.message : "Não foi possível exportar."));
    setExporting(false);
    setProgress(null);
    setExportOpen(false);
    setError(failure);
  }

  /** Monta o arquivo e o baixa; devolve o que deu errado ou ficou de fora, ou nulo. */
  async function buildAndDownload(keys: BackupAreaKey[]): Promise<string | null> {
    const results = await Promise.all(keys.map((key) => exportArea(backupAreaOf(key))));
    const files: BackupAreas = {};

    for (const [index, result] of results.entries()) {
      if (!result.ok) {
        return `${backupAreaOf(keys[index]).label}: ${result.message}`;
      }

      files[keys[index]] = result.file;
    }

    const file = buildFullBackup(files);
    const exportedAt = new Date(file.exportedAt);
    const json = new Blob([JSON.stringify(file)], { type: "application/json" });
    const refs = keys.flatMap((key) => filesOfArea(key, files[key]));

    if (refs.length === 0) {
      downloadBlob(json, fullBackupFileName(exportedAt));
      showAppToast({ tone: "success", title: "Backup exportado", description: `${joinLabels(keys)}.` });
      return null;
    }

    const downloaded = await downloadFiles(refs, showProgress);
    const zip = await createZip([{ name: BACKUP_JSON_NAME, data: json }, ...downloaded.files.map(({ ref, data }) => ({ name: ref.path, data }))], exportedAt);
    downloadBlob(zip, fullBackupFileName(exportedAt, "zip"));
    showAppToast({ tone: "success", title: "Backup exportado", description: `${joinLabels(keys)}, com ${downloaded.files.length} fotos e PDFs.` });

    return downloaded.missing.length > 0
      ? `O backup foi salvo, mas ${downloaded.missing.length === 1 ? "1 arquivo não foi encontrado e ficou" : `${downloaded.missing.length} arquivos não foram encontrados e ficaram`} de fora: ${downloaded.missing
          .slice(0, 5)
          .map((ref) => ref.path.split("/").at(-1)!.replace(`-${ref.id}`, ""))
          .join(", ")}${downloaded.missing.length > 5 ? "…" : ""}.`
      : null;
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    setError(null);
    setChecking(true);

    let parsed: unknown;
    let files = NO_FILES;
    try {
      if (await isZip(file)) {
        const entries = await readZip(file);
        const json = findBackupJson(entries);
        if (!json) throw new ZipError(`${file.name} não tem o ${BACKUP_JSON_NAME}: não é um backup do Prumo.`);
        parsed = JSON.parse(new TextDecoder().decode(await json.read()));
        files = indexById(entries);
      } else {
        parsed = JSON.parse(await file.text());
      }
    } catch (reason) {
      setChecking(false);
      setError(reason instanceof ZipError ? reason.message : `${file.name} não é um arquivo de backup válido.`);
      return;
    }

    const source = readBackupFile(parsed);

    if (!source.ok) {
      setChecking(false);
      setError(source.message);
      return;
    }

    const keys = AREA_ORDER.filter((key) => key in source.areas);
    const entries = await Promise.all(
      keys.map(async (key): Promise<Entry> => {
        if (!areas.includes(key)) {
          return { area: key, status: "blocked", message: `Você não tem acesso a ${backupAreaOf(key).label}.` };
        }

        const result = await checkArea(backupAreaOf(key), source.areas[key]);

        return result.ok
          ? { area: key, status: "ready", file: source.areas[key], summary: summarizePreview(key, result.preview) }
          : { area: key, status: "blocked", message: result.message };
      }),
    );
    setChecking(false);

    const ready = entries.filter((entry): entry is Ready => entry.status === "ready");

    if (ready.length === 0) {
      const blocked = entries as Blocked[];
      setError(
        blocked.length === 1
          ? blocked[0].message
          : blocked.map((entry) => `${backupAreaOf(entry.area).label}: ${entry.message}`).join(" "),
      );
      return;
    }

    setPending({ entries, exportedAt: source.exportedAt, files });
    setInclude(new Set(ready.map((entry) => entry.area)));
    setDialogOpen(true);
  }

  async function restore() {
    if (!pending) {
      return;
    }

    const chosen = pending.entries.filter((entry): entry is Ready => entry.status === "ready" && include.has(entry.area));

    setRestoring(true);
    // O mesmo id em todas as áreas liga as restaurações numa importação só no histórico.
    const importId = randomId();
    const done: { area: BackupAreaKey; text: string }[] = [];
    let failure: { area: BackupAreaKey; message: string } | null = null;

    // Uma área por vez, cada uma numa transação da rota dela: se uma falhar, as
    // anteriores já estão restauradas e a tela diz quais.
    for (const entry of chosen) {
      // As fotos e os PDFs primeiro: se algum falhar, os dados da área ainda são os de antes.
      const result = await uploadFiles(filesOfArea(entry.area, entry.file), pending.files, showProgress).then(
        () => restoreArea(backupAreaOf(entry.area), entry.file, importId),
        (reason: unknown) => ({ ok: false as const, message: reason instanceof Error ? reason.message : "Não foi possível guardar as fotos e os PDFs." }),
      );
      setProgress(null);

      if (!result.ok) {
        failure = { area: entry.area, message: result.message };
        break;
      }

      done.push({ area: entry.area, text: `${backupAreaOf(entry.area).label}: ${describeRestored(entry.area, result.counts)}` });
    }

    setRestoring(false);
    setDialogOpen(false);

    if (done.length > 0) {
      showAppToast({ tone: "success", title: "Backup restaurado", description: `${done.map((item) => item.text).join("; ")}.` });
      router.refresh();
    }

    if (failure) {
      setError(
        `${backupAreaOf(failure.area).label} não foi restaurado: ${failure.message}${
          done.length > 0 ? ` Já restaurado: ${joinLabels(done.map((item) => item.area))}.` : ""
        }`,
      );
    }
  }

  return (
    <section
      id="backup"
      data-testid="backup-section"
      data-hydrated={hydrated || undefined}
      className="premium-panel scroll-mt-32 rounded-[24px] p-5 sm:p-6"
      aria-labelledby="backup-title"
    >
      <div className="flex items-center gap-2">
        <ArchiveIcon aria-hidden="true" className="text-primary" size={16} weight="duotone" />
        <h2 id="backup-title" className="text-base font-semibold tracking-[-0.025em]">
          Backup dos dados
        </h2>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {/* Com mais de uma área, escolher quais entram no arquivo é um modal; com uma só não há o que escolher. */}
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={busy}
          onClick={available.length > 1 ? () => setExportOpen(true) : exportBackup}
        >
          {exporting ? (
            <CircleNotchIcon aria-hidden="true" className="mr-2 animate-spin" size={14} weight="bold" />
          ) : (
            // Exportar sai do app (seta para fora); importar entra (spec 078).
            <UploadSimpleIcon aria-hidden="true" className="mr-2" size={14} weight="bold" />
          )}
          {exporting ? (progress ?? "Exportando…") : "Exportar backup"}
        </button>
        <button type="button" className={primaryButtonClass} disabled={busy} onClick={() => input.current?.click()}>
          {checking ? (
            <CircleNotchIcon aria-hidden="true" className="animate-spin" size={14} weight="bold" />
          ) : (
            <DownloadSimpleIcon aria-hidden="true" size={14} weight="bold" />
          )}
          {checking ? "Conferindo arquivo…" : "Importar backup"}
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json,application/zip,.zip"
          className="sr-only"
          tabIndex={-1}
          aria-label="Arquivo de backup"
          onChange={chooseFile}
        />
      </div>

      {error ? (
        <p role="alert" className="mt-4 flex items-start gap-2 text-xs leading-5 text-destructive">
          <WarningCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} weight="fill" />
          {error}
        </p>
      ) : null}

      {history.length > 0 ? (
        <section className="mt-6 border-t border-border/70 pt-5" aria-label="Histórico de importações" data-testid="backup-history">
          <div className="flex items-center gap-2">
            <ClockCounterClockwiseIcon aria-hidden="true" className="text-primary" size={16} weight="duotone" />
            <h3 className="text-sm font-semibold tracking-[-0.02em]">Histórico de importações</h3>
          </div>
          {/* Cada importação do arquivo é uma linha-mãe, e as áreas que ela restaurou ficam embaixo. */}
          <ol className="mt-4 space-y-4">
            {history.map((entry) => (
              <li key={entry.id} data-history-kind="import" data-history-id={entry.id} className="text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <DownloadSimpleIcon aria-hidden="true" className="-mx-px text-chart-up" size={12} weight="bold" />
                  <span className="text-foreground">Backup importado</span>
                  <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[length:var(--fs-10)] text-muted-foreground">
                    exportado em <LocalDateTime iso={entry.exportedAt} />
                  </span>
                  <LocalDateTime iso={entry.importedAt} className="ml-auto font-mono text-[length:var(--fs-10)] text-muted-foreground" />
                </div>
                <ul className="mt-2 ml-1.5 space-y-1 border-l border-border/70 pl-4" aria-label="Áreas restauradas">
                  {entry.areas.map((area) => (
                    <li key={area.area} data-history-area={area.area} className="flex items-center gap-2 text-muted-foreground">
                      <span className="text-foreground/85">{importAreaLabel(area.area)}</span>
                      <span className="font-mono text-[length:var(--fs-10)]">v{area.formatVersion}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <Dialog.Root open={exportOpen} onOpenChange={(open) => !exporting && setExportOpen(open)}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={popupClass} data-testid="backup-export-dialog">
            <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Exportar backup</Dialog.Title>
              <Dialog.Close
                aria-label="Fechar"
                disabled={exporting}
                className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <XIcon aria-hidden="true" size={14} weight="bold" />
              </Dialog.Close>
            </header>
            <fieldset className="flex min-w-0 flex-col gap-2 border-0 px-5 py-4 sm:px-6">
              <legend className="mb-2 text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                Áreas do backup
              </legend>
              {available.map((key) => (
                <label
                  key={key}
                  className="flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-background/50 px-3 text-sm text-foreground"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 cursor-pointer accent-primary"
                    checked={selected.has(key)}
                    disabled={exporting}
                    onChange={() => setSelected((current) => toggle(current, key))}
                  />
                  {backupAreaOf(key).label}
                </label>
              ))}
            </fieldset>
            <footer className="flex justify-end gap-2 border-t border-border/70 px-5 py-4 sm:px-6">
              <Dialog.Close className={secondaryButtonClass} disabled={exporting}>
                Cancelar
              </Dialog.Close>
              <button
                type="button"
                className={primaryButtonClass}
                disabled={exporting || !available.some((key) => selected.has(key))}
                onClick={exportBackup}
              >
                {exporting ? (
                  <CircleNotchIcon aria-hidden="true" className="animate-spin" size={14} weight="bold" />
                ) : (
                  <UploadSimpleIcon aria-hidden="true" size={14} weight="bold" />
                )}
                {exporting ? (progress ?? "Exportando…") : "Exportar"}
              </button>
            </footer>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={dialogOpen} onOpenChange={(open) => !restoring && setDialogOpen(open)}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={popupClass} data-testid="backup-dialog">
            {pending ? (
              <>
                <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
                  <div className="min-w-0">
                    <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Importar este backup?</Dialog.Title>
                    <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">
                      {pending.exportedAt ? `Exportado em ${formatRefreshDateTime(pending.exportedAt)}. ` : ""}
                      Os dados de cada área marcada serão substituídos pelos do arquivo; exporte um backup antes se quiser
                      guardá-los.
                    </Dialog.Description>
                  </div>
                  <Dialog.Close
                    aria-label="Fechar"
                    disabled={restoring}
                    className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <XIcon aria-hidden="true" size={14} weight="bold" />
                  </Dialog.Close>
                </header>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
                  {pending.entries.map((entry) => {
                    const { label } = backupAreaOf(entry.area);

                    return (
                      <section key={entry.area} aria-label={label} data-testid={`backup-area-${entry.area}`}>
                        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold">
                          <input
                            type="checkbox"
                            className="size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
                            checked={include.has(entry.area)}
                            disabled={entry.status === "blocked" || restoring}
                            onChange={() => setInclude((current) => toggle(current, entry.area))}
                          />
                          {label}
                          {entry.status === "ready" && entry.summary.range ? (
                            <span className="text-[length:var(--fs-11)] font-normal text-muted-foreground">{entry.summary.range}</span>
                          ) : null}
                        </label>

                        {entry.status === "blocked" ? (
                          <p role="alert" className="mt-2 flex items-start gap-2 text-xs leading-5 text-destructive">
                            <WarningCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} weight="fill" />
                            {entry.message}
                          </p>
                        ) : (
                          <>
                            <table className="mt-2 w-full text-left text-xs">
                              <thead>
                                <tr className="text-[length:var(--fs-9)] font-semibold tracking-[0.13em] text-muted-foreground uppercase">
                                  <th className="py-1.5 font-semibold">Dados</th>
                                  <th className="py-1.5 text-right font-semibold">Hoje</th>
                                  <th className="py-1.5 text-right font-semibold">No backup</th>
                                </tr>
                              </thead>
                              <tbody>
                                {entry.summary.rows.map((row) => (
                                  <tr key={row.label} className="border-t border-border/60">
                                    <td className="py-1.5 text-foreground/85">{row.label}</td>
                                    <td className="py-1.5 text-right font-mono text-muted-foreground tabular-nums">{row.current}</td>
                                    <td className="py-1.5 text-right font-mono text-foreground tabular-nums">{row.file}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            {entry.area === "investments" ? (
                              <p className="mt-2 text-[length:var(--fs-11)] leading-5 text-muted-foreground">
                                Das cotações automáticas, que são de todos, só entram as que faltarem.
                              </p>
                            ) : null}
                            {[...entry.summary.warnings, ...filesNote(entry, pending.files)].map((message) => (
                              <p key={message} className="mt-2 text-[length:var(--fs-11)] leading-5 text-muted-foreground">
                                {message}
                              </p>
                            ))}
                          </>
                        )}
                      </section>
                    );
                  })}
                </div>

                <footer className="flex justify-end gap-2 border-t border-border/70 px-5 py-4 sm:px-6">
                  <Dialog.Close className={secondaryButtonClass} disabled={restoring}>
                    Cancelar
                  </Dialog.Close>
                  <button
                    type="button"
                    className={primaryButtonClass}
                    disabled={restoring || include.size === 0}
                    onClick={restore}
                  >
                    {restoring ? <CircleNotchIcon aria-hidden="true" className="animate-spin" size={14} weight="bold" /> : null}
                    {restoring ? (progress ?? "Importando…") : "Importar"}
                  </button>
                </footer>
              </>
            ) : null}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
