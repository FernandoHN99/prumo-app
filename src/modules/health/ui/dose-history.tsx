"use client";

import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react/dist/ssr";

import type { HealthView, HistoryDose, MedicationItem } from "@/modules/health/application/get-health-view";
import { formatDose } from "@/modules/health/domain/dose";
import { businessTimeOf, formatDayHeading } from "@/modules/health/domain/time";
import { pluralDoses } from "@/modules/health/ui/health-format";

// Histórico das doses do período (spec 120): do dia mais recente ao mais antigo, com o total de cada dia no
// cabeçalho e, em cada dose, a hora, a quantidade, o motivo e o lápis e a lixeira (spec 043). O mesmo desenho
// vale no computador e no celular: o motivo vai numa linha própria embaixo, para nenhum texto ficar espremido.

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-white/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 sm:size-8";

export function DoseHistory({
  history,
  medication,
  onEdit,
  onDelete,
  onMore,
  busy,
}: {
  history: HealthView["history"];
  medication: MedicationItem;
  onEdit: (dose: HistoryDose) => void;
  onDelete: (dose: HistoryDose) => void;
  onMore: () => void;
  busy: boolean;
}) {
  return (
    <section aria-label="Histórico de doses" className="premium-panel rounded-[24px] p-5 sm:p-7" data-testid="dose-history">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-[-0.02em]">Histórico</h2>
        <span className="text-[length:var(--fs-11)] text-muted-foreground" data-testid="dose-history-count">
          {history.total === 0 ? "Nenhuma dose" : history.shown < history.total ? `${history.shown} de ${history.total}` : pluralDoses(history.total)}
        </span>
      </div>

      {history.total === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-border/70 px-6 py-8 text-center text-[length:var(--fs-11)] leading-5 text-muted-foreground">
          Nenhuma dose registrada neste período.
        </p>
      ) : (
        <ol className="mt-4 space-y-4">
          {history.days.map((group) => (
            <li key={group.day} data-testid="dose-day" data-day={group.day}>
              <p className="flex items-baseline justify-between gap-3 px-1 pb-1.5 text-[length:var(--fs-11)]">
                <span className="font-semibold text-foreground">{formatDayHeading(group.day)}</span>
                <span className="font-mono text-muted-foreground">
                  {pluralDoses(group.count)} · {formatDose(group.totalMilli, medication.unit)}
                </span>
              </p>
              <ul className="divide-y divide-border/50 rounded-xl border border-border/70">
                {group.doses.map((dose) => {
                  const time = businessTimeOf(new Date(dose.takenAt));

                  return (
                    <li key={dose.id} data-testid="dose-row" className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 pr-1.5 pl-3">
                      <span className="w-11 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{time}</span>
                      <span className="min-w-0 flex-1 font-mono text-sm text-foreground tabular-nums">{formatDose(dose.amount, medication.unit)}</span>
                      <button type="button" aria-label={`Editar a dose das ${time}`} data-testid="dose-edit" disabled={busy} onClick={() => onEdit(dose)} className={iconButton}>
                        <PencilSimpleIcon aria-hidden="true" size={15} />
                      </button>
                      <button type="button" aria-label={`Apagar a dose das ${time}`} data-testid="dose-delete" disabled={busy} onClick={() => onDelete(dose)} className={iconButton}>
                        <TrashIcon aria-hidden="true" size={15} />
                      </button>
                      {dose.reason ? (
                        <p className="order-last basis-full pr-2 pb-1 pl-14 text-xs leading-5 break-words text-muted-foreground" data-testid="dose-reason-text">
                          {dose.reason}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {history.shown < history.total ? (
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={onMore}
            disabled={busy}
            data-testid="dose-history-more"
            className="inline-flex h-9 items-center rounded-lg border border-border px-3.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            Ver mais
          </button>
        </div>
      ) : null}
    </section>
  );
}
