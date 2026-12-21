"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CheckIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useRef, useState, useTransition, type FormEvent, type RefObject } from "react";

import { randomId } from "@/lib/random-id";
import { deleteDoseAction, registerDoseAction, updateDoseAction, type HealthActionResult } from "@/app/actions/health";
import { DatePicker } from "@/components/ui/date-picker";
import { adornmentClass, field } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import type { HistoryDose, MedicationItem } from "@/modules/health/application/get-health-view";
import {
  DOSE_UNIT_LABELS,
  formatDose,
  formatDoseInput,
  isValidDose,
  MAX_REASON_LENGTH,
  parseDoseInput,
} from "@/modules/health/domain/dose";
import { formatDateTime, toLocalInput } from "@/modules/health/domain/time";
import { backdropClass, Field, inputClass, primaryButtonClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// Registrar, corrigir e apagar uma dose (spec 120). Registrar é o fluxo principal e tem de ser rápido: o
// diálogo abre com a dose padrão já preenchida e "Quando: agora", então salvar são dois toques. A data e a
// hora só aparecem quando o usuário pede (para lançar uma dose do passado) ou ao corrigir uma dose. O foco
// inicial é o botão Salvar, para o teclado do celular não abrir sozinho.

export type DoseDialogTarget =
  | { mode: "create"; medication: MedicationItem }
  | { mode: "edit"; medication: MedicationItem; dose: HistoryDose };

export type DoseDeleteTarget = { medication: MedicationItem; dose: HistoryDose };

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(460px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

const destructiveButtonClass =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 text-xs font-semibold text-destructive outline-none transition-colors hover:bg-destructive/15 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40";

export function DoseDialog({
  open,
  onOpenChange,
  target,
  formKey,
  today,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: DoseDialogTarget | null;
  /** Muda a cada abertura: o formulário recomeça, com um `id` de pedido novo. */
  formKey: number;
  /** Hoje em São Paulo, "AAAA-MM-DD": o último dia que o calendário aceita. */
  today: string;
  onSaved: (result: HealthActionResult) => void;
}) {
  const saveRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="dose-dialog" initialFocus={saveRef}>
          {target ? (
            <DoseForm key={formKey} target={target} today={today} saveRef={saveRef} onClose={() => onOpenChange(false)} onSaved={onSaved} />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DoseForm({
  target,
  today,
  saveRef,
  onClose,
  onSaved,
}: {
  target: DoseDialogTarget;
  today: string;
  saveRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSaved: (result: HealthActionResult) => void;
}) {
  const editing = target.mode === "edit";
  const { medication } = target;
  const [requestId] = useState(() => randomId());
  const [amount, setAmount] = useState(formatDoseInput(editing ? target.dose.amount : medication.defaultDose));
  const [reason, setReason] = useState(editing ? (target.dose.reason ?? "") : "");
  const initialWhen = editing ? toLocalInput(new Date(target.dose.takenAt)) : null;
  // Registrar: "agora" até o usuário pedir outra data e hora; corrigir: sempre a data e a hora da dose.
  const [whenOpen, setWhenOpen] = useState(editing);
  const [date, setDate] = useState(initialWhen ? initialWhen.slice(0, 10) : today);
  const [time, setTime] = useState(initialWhen ? initialWhen.slice(11, 16) : "");
  const [touched, setTouched] = useState(false);
  // Conferido ao salvar (o relógio não entra na renderização) e limpo quando a data ou a hora mudam.
  const [futureWhen, setFutureWhen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const amountValid = isValidDose(parseDoseInput(amount));
  const whenFilled = date !== "" && /^\d{2}:\d{2}$/.test(time);
  const reasonValid = reason.length <= MAX_REASON_LENGTH;
  const whenValid = !whenOpen || (whenFilled && !futureWhen);
  const unit = DOSE_UNIT_LABELS[medication.unit];

  const openWhen = () => {
    setDate(today);
    setTime(toLocalInput(new Date()).slice(11, 16));
    setWhenOpen(true);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);

    const future = whenOpen && whenFilled && `${date}T${time}` > toLocalInput(new Date(Date.now() + 5 * 60 * 1000));
    setFutureWhen(future);

    if (!amountValid || !reasonValid || !whenValid || future) {
      return;
    }

    // "Agora" é o instante de salvar, não o de abrir o diálogo.
    const takenAt = whenOpen ? `${date}T${time}` : toLocalInput(new Date());

    startSaving(async () => {
      const result = editing
        ? await updateDoseAction({ id: target.dose.id, amount, takenAt, reason })
        : await registerDoseAction({ doses: [{ id: requestId, medicationId: medication.id, amount, takenAt, reason }] });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      onSaved(result);
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">{editing ? "Editar dose" : "Registrar dose"}</Dialog.Title>
          <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">{medication.name}</Dialog.Description>
        </div>
        <Dialog.Close
          aria-label="Fechar"
          className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <XIcon aria-hidden="true" size={14} weight="bold" />
        </Dialog.Close>
      </header>

      <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        <Field label="Dose">
          <div className="relative">
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
              aria-label="Dose"
              aria-invalid={touched && !amountValid ? true : undefined}
              data-testid="dose-amount"
              data-featured
              className={cn(field({ size: "featured" }), "pr-14 font-mono tabular-nums", touched && !amountValid && "border-destructive")}
            />
            <span className={cn("pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2", adornmentClass)}>{unit}</span>
          </div>
          {touched && !amountValid ? (
            <p role="alert" className="mt-1.5 text-[length:var(--fs-11)] text-destructive">
              Informe uma dose maior que zero, com até três casas decimais.
            </p>
          ) : null}
        </Field>

        {whenOpen ? (
          <div>
            <span className="mb-1 block text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Quando</span>
            <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
              <DatePicker value={date} onChange={(value) => { setDate(value); setFutureWhen(false); }} max={today} min="2000-01-01" aria-label="Data da dose" invalid={touched && date === ""} />
              <input
                type="time"
                value={time}
                onChange={(event) => {
                  setTime(event.target.value);
                  setFutureWhen(false);
                }}
                aria-label="Hora da dose"
                data-testid="dose-time"
                className={cn(inputClass, "font-mono tabular-nums", touched && (!whenValid || futureWhen) && "border-destructive")}
              />
            </div>
            {touched && (!whenValid || futureWhen) ? (
              <p role="alert" className="mt-1.5 text-[length:var(--fs-11)] text-destructive">
                {futureWhen ? "A data e a hora não podem estar no futuro." : "Informe a data e a hora da dose."}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="mb-1 block text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Quando</span>
              <span className="text-sm text-foreground" data-testid="dose-when-now">
                Agora
              </span>
            </div>
            <button type="button" onClick={openWhen} data-testid="dose-when-toggle" className={secondaryButtonClass}>
              Alterar data e hora
            </button>
          </div>
        )}

        <Field label="Motivo (opcional)">
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={MAX_REASON_LENGTH}
            aria-label="Motivo"
            data-testid="dose-reason"
            placeholder="Por que tomou?"
            className={field({ size: "area" })}
          />
          <span className="mt-1 block text-right font-mono text-[length:var(--fs-10)] text-muted-foreground">
            {reason.length}/{MAX_REASON_LENGTH}
          </span>
        </Field>
      </div>

      <div className="space-y-3 border-t border-border/70 px-5 py-4 sm:px-6">
        {error ? (
          <p role="alert" className="text-xs text-destructive" data-testid="dose-error">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Dialog.Close className={secondaryButtonClass}>Cancelar</Dialog.Close>
          <button ref={saveRef} type="submit" disabled={saving} data-testid="dose-save" className={primaryButtonClass}>
            <CheckIcon aria-hidden="true" size={14} weight="bold" />
            {saving ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Confirmação de apagar uma dose: sem Desfazer, então o texto diz exatamente o que será apagado. */
export function DoseDeleteDialog({
  target,
  onOpenChange,
  onDeleted,
}: {
  target: DoseDeleteTarget | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: (result: HealthActionResult) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDeleting] = useTransition();

  const confirm = () => {
    if (!target) {
      return;
    }

    startDeleting(async () => {
      const result = await deleteDoseAction({ ids: [target.dose.id] });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setError(null);
      onDeleted(result);
      onOpenChange(false);
    });
  };

  return (
    <Dialog.Root
      open={target !== null}
      onOpenChange={(next) => {
        setError(null);
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="dose-delete-dialog">
          <header className="border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
            <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Apagar dose?</Dialog.Title>
            <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">
              {target
                ? `${target.medication.name}, ${formatDose(target.dose.amount, target.medication.unit)}, em ${formatDateTime(new Date(target.dose.takenAt))}. Não dá para desfazer.`
                : ""}
            </Dialog.Description>
          </header>
          <div className="space-y-3 px-5 py-4 sm:px-6">
            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Dialog.Close className={secondaryButtonClass}>Cancelar</Dialog.Close>
              <button type="button" onClick={confirm} disabled={deleting} data-testid="dose-delete-confirm" className={destructiveButtonClass}>
                {deleting ? "Apagando…" : "Apagar"}
              </button>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export { destructiveButtonClass };
