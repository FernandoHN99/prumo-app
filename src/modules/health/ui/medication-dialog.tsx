"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArchiveIcon, ArrowCounterClockwiseIcon, CheckIcon, TrashIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useState, useTransition, type FormEvent } from "react";

import {
  archiveMedicationAction,
  createMedicationAction,
  deleteMedicationAction,
  updateMedicationAction,
  type HealthActionResult,
} from "@/app/actions/health";
import { Picker } from "@/components/ui/picker";
import { cn } from "@/lib/utils";
import type { MedicationItem } from "@/modules/health/application/get-health-view";
import {
  cleanMedicationName,
  DOSE_UNITS,
  DOSE_UNIT_LABELS,
  DOSE_UNIT_NAMES,
  formatDoseInput,
  isDoseUnit,
  isValidDose,
  MAX_NAME_LENGTH,
  parseDoseInput,
  type DoseUnit,
} from "@/modules/health/domain/dose";
import { destructiveButtonClass } from "@/modules/health/ui/dose-dialog";
import { backdropClass, Field, inputClass, primaryButtonClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// Cadastro e ajustes de um remédio (spec 120): nome, dose padrão e unidade. A dose padrão só preenche os
// próximos registros (as doses já registradas guardam a própria), e a unidade fica fixa depois da primeira
// dose. No modal de ajustes, arquivar tira o remédio da lista sem apagar o histórico, e excluir só vale para
// um remédio sem doses.

export type MedicationDialogTarget = { mode: "create" } | { mode: "edit"; medication: MedicationItem };

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(460px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

const UNIT_OPTIONS = DOSE_UNITS.map((unit) => ({ value: unit, label: DOSE_UNIT_NAMES[unit] }));

export function MedicationDialog({
  open,
  onOpenChange,
  target,
  formKey,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: MedicationDialogTarget | null;
  formKey: number;
  /** `id` é o do remédio criado, para a tela passar a mostrá-lo. */
  onSaved: (result: HealthActionResult) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="medication-dialog">
          {target ? <MedicationForm key={formKey} target={target} onClose={() => onOpenChange(false)} onSaved={onSaved} /> : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MedicationForm({
  target,
  onClose,
  onSaved,
}: {
  target: MedicationDialogTarget;
  onClose: () => void;
  onSaved: (result: HealthActionResult) => void;
}) {
  const medication = target.mode === "edit" ? target.medication : null;
  const [name, setName] = useState(medication?.name ?? "");
  const [dose, setDose] = useState(medication ? formatDoseInput(medication.defaultDose) : "");
  const [unit, setUnit] = useState<DoseUnit>(medication?.unit ?? "MG");
  const [touched, setTouched] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const cleanName = cleanMedicationName(name);
  const nameValid = cleanName.length >= 1 && cleanName.length <= MAX_NAME_LENGTH;
  const doseValid = isValidDose(parseDoseInput(dose));
  const unitLocked = (medication?.doseCount ?? 0) > 0;

  const run = (operation: () => Promise<HealthActionResult>) =>
    startSaving(async () => {
      const result = await operation();

      if (!result.ok) {
        setError(result.message);
        return;
      }

      onSaved(result);
      onClose();
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);

    if (!nameValid || !doseValid) {
      return;
    }

    run(() =>
      medication
        ? updateMedicationAction({ id: medication.id, name: cleanName, defaultDose: dose, unit })
        : createMedicationAction({ name: cleanName, defaultDose: dose, unit }),
    );
  };

  return (
    <form onSubmit={submit} noValidate>
      <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">{medication ? "Ajustes do remédio" : "Novo remédio"}</Dialog.Title>
          <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">
            {medication
              ? "A dose padrão vale para os próximos registros; as doses já registradas não mudam."
              : "A dose padrão aparece pronta toda vez que você registrar uma dose."}
          </Dialog.Description>
        </div>
        <Dialog.Close
          aria-label="Fechar"
          className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <XIcon aria-hidden="true" size={14} weight="bold" />
        </Dialog.Close>
      </header>

      <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        <Field label="Nome">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_NAME_LENGTH + 20}
            autoComplete="off"
            aria-label="Nome do remédio"
            data-testid="medication-name"
            className={cn(inputClass, touched && !nameValid && "border-destructive")}
          />
          {touched && !nameValid ? (
            <p role="alert" className="mt-1.5 text-[length:var(--fs-11)] text-destructive">
              Informe o nome do remédio (até {MAX_NAME_LENGTH} caracteres).
            </p>
          ) : null}
        </Field>

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
          <Field label="Dose padrão">
            <input
              value={dose}
              onChange={(event) => setDose(event.target.value)}
              inputMode="decimal"
              autoComplete="off"
              aria-label="Dose padrão"
              data-testid="medication-dose"
              className={cn(inputClass, "font-mono tabular-nums", touched && !doseValid && "border-destructive")}
            />
          </Field>
          <div>
            <span className="mb-1 block text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Unidade</span>
            <Picker
              aria-label="Unidade da dose"
              options={UNIT_OPTIONS}
              value={unit}
              onValueChange={(value) => (isDoseUnit(value) ? setUnit(value) : undefined)}
              disabled={unitLocked}
            />
          </div>
        </div>
        {touched && !doseValid ? (
          <p role="alert" className="-mt-2 text-[length:var(--fs-11)] text-destructive">
            Informe uma dose maior que zero, com até três casas decimais.
          </p>
        ) : null}
        {unitLocked ? (
          <p className="-mt-2 text-[length:var(--fs-11)] leading-4 text-muted-foreground">
            A unidade ({DOSE_UNIT_LABELS[unit]}) fica fixa depois da primeira dose, para o histórico não mudar de grandeza.
          </p>
        ) : null}

        {medication ? (
          <section aria-label="Arquivar ou excluir" className="space-y-2 border-t border-border/70 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                data-testid="medication-archive"
                className={secondaryButtonClass}
                onClick={() => run(() => archiveMedicationAction({ id: medication.id, archived: !medication.archived }))}
              >
                {medication.archived ? (
                  <ArrowCounterClockwiseIcon aria-hidden="true" className="mr-1.5" size={14} />
                ) : (
                  <ArchiveIcon aria-hidden="true" className="mr-1.5" size={14} />
                )}
                {medication.archived ? "Reativar remédio" : "Arquivar remédio"}
              </button>
              {medication.doseCount === 0 ? (
                confirmDelete ? (
                  <button
                    type="button"
                    disabled={saving}
                    data-testid="medication-delete-confirm"
                    className={destructiveButtonClass}
                    onClick={() => run(() => deleteMedicationAction({ id: medication.id }))}
                  >
                    <TrashIcon aria-hidden="true" size={14} />
                    Confirmar exclusão
                  </button>
                ) : (
                  <button type="button" data-testid="medication-delete" className={secondaryButtonClass} onClick={() => setConfirmDelete(true)}>
                    <TrashIcon aria-hidden="true" className="mr-1.5" size={14} />
                    Excluir remédio
                  </button>
                )
              ) : null}
            </div>
            <p className="text-[length:var(--fs-11)] leading-4 text-muted-foreground">
              {medication.doseCount > 0
                ? `Há ${medication.doseCount} ${medication.doseCount === 1 ? "dose registrada" : "doses registradas"}: arquivar tira o remédio da lista sem apagar o histórico.`
                : "Sem doses registradas, o remédio pode ser excluído."}
            </p>
          </section>
        ) : null}
      </div>

      <div className="space-y-3 border-t border-border/70 px-5 py-4 sm:px-6">
        {error ? (
          <p role="alert" className="text-xs text-destructive" data-testid="medication-error">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Dialog.Close className={secondaryButtonClass}>Cancelar</Dialog.Close>
          <button type="submit" disabled={saving} data-testid="medication-save" className={primaryButtonClass}>
            <CheckIcon aria-hidden="true" size={14} weight="bold" />
            {saving ? "Salvando…" : medication ? "Salvar" : "Cadastrar"}
          </button>
        </div>
      </div>
    </form>
  );
}
