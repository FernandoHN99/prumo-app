"use client";

import { CameraIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";

import {
  deleteAdjustmentAction,
  deleteEventAction,
  deletePhaseAction,
  deletePlanAction,
  saveAdjustmentAction,
  savePhaseAction,
  type DietActionResult,
} from "@/app/actions/diet";
import { Badge } from "@/components/product/badge";
import { headerButton } from "@/components/product/page-controls";
import { DatePicker } from "@/components/ui/date-picker";
import { field } from "@/components/ui/field";
import { Picker } from "@/components/ui/picker";
import { randomId } from "@/lib/random-id";
import { cn } from "@/lib/utils";
import type { DietAdjustmentView, DietCheckInView, DietEventView, DietPhaseView, DietPlanDetail } from "@/modules/diet/application/get-diet-view";
import { formatDateShort } from "@/modules/diet/domain/dates";
import { CheckInForm, DialogShell, EventForm, Footer, Grid, PlanForm, PosePicker, POSES, uploadPhoto, type ChosenPhotos } from "@/modules/diet/ui/diet-dialogs";
import { EVENT_CATEGORY_LABELS, PHASE_KIND_LABELS, POSE_LABELS } from "@/modules/diet/ui/diet-format";
import { Field, inputClass } from "@/modules/portfolio/ui/edit-dialogs";
import { EditToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";

// O que a Dieta só fazia pelo MCP e agora também tem tela (spec 143): corrigir um check-in, um evento, uma dieta, uma
// fase e um ajuste, e apagar dieta, fase, evento e ajuste (sempre com confirmação). Cada botão traz o próprio diálogo e o
// aviso do resultado, como o `DeleteCheckInButton`.

const iconButton =
  "grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";

/** O aviso do resultado e a atualização da tela, comuns a todos os botões. */
function useFeedback() {
  const router = useRouter();
  const sequence = useRef(0);
  const [toast, setToast] = useState<EditToastState | null>(null);

  return {
    done: (result: DietActionResult) => {
      setToast({ id: ++sequence.current, tone: result.ok ? "success" : "error", message: result.message });
      if (result.ok) router.refresh();
    },
    toast: <EditToast toast={toast} onDismiss={() => setToast(null)} onUndo={() => undefined} undoing={false} />,
  };
}

/** A lixeira de um registro, com confirmação: não há desfazer. */
export function DeleteRecordButton({
  label,
  title,
  description,
  run,
  testId,
  button,
}: {
  /** O nome acessível da lixeira. */
  label: string;
  title: string;
  description: string;
  run: () => Promise<DietActionResult>;
  testId: string;
  /** Troca a lixeira pequena por um botão de texto. */
  button?: ReactNode;
}) {
  const feedback = useFeedback();
  const [open, setOpen] = useState(false);
  const [saving, startSaving] = useTransition();

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      feedback.done(await run());
      setOpen(false);
    });
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={label} className={button ? undefined : cn(iconButton, "hover:text-destructive")} data-testid={testId}>
        {button ?? <TrashIcon aria-hidden="true" size={14} weight="duotone" />}
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title={title} description={description} testId={`${testId}-dialog`}>
        <form onSubmit={confirm}>
          <Footer saving={saving} error={null} onClose={() => setOpen(false)} label="Apagar" />
        </form>
      </DialogShell>
      {feedback.toast}
    </>
  );
}

/** O lápis que abre um formulário de correção num diálogo. */
function EditDialogButton({ label, title, description, testId, wide, children }: { label: string; title: string; description?: string; testId: string; wide?: boolean; children: (close: () => void, done: (result: DietActionResult) => void) => ReactNode }) {
  const feedback = useFeedback();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setKey((value) => value + 1);
          setOpen(true);
        }}
        aria-label={label}
        className={iconButton}
        data-testid={testId}
      >
        <PencilSimpleIcon aria-hidden="true" size={14} weight="duotone" />
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title={title} description={description} testId={`${testId}-dialog`} wide={wide}>
        <div key={key} className="flex min-h-0 flex-col">
          {children(() => setOpen(false), feedback.done)}
        </div>
      </DialogShell>
      {feedback.toast}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------- check-in

/** Corrige o relato de um check-in salvo (as fotos se tratam uma a uma no visualizador). */
export function EditCheckInButton({ checkIn, today, label }: { checkIn: DietCheckInView; today: string; label: string }) {
  const feedback = useFeedback();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Editar o check-in ${label}`} className={headerButton({ variant: "secondary" })} data-testid="diet-edit-checkin">
        <PencilSimpleIcon aria-hidden="true" size={14} weight="duotone" />
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title="Editar check-in" description={`O relato do check-in ${label}.`} testId="diet-edit-checkin-dialog">
        {open ? <CheckInForm today={today} initial={checkIn} onClose={() => setOpen(false)} onDone={feedback.done} /> : null}
      </DialogShell>
      {feedback.toast}
    </>
  );
}

/** Envia as fotos que faltam num check-in salvo, ou troca o arquivo das que já estão lá (spec 146). */
export function CheckInPhotosButton({ checkIn }: { checkIn: DietCheckInView }) {
  const feedback = useFeedback();
  const [open, setOpen] = useState(false);
  const empty = !checkIn.photos.some((photo) => POSES.some((pose) => pose === photo.pose));

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={headerButton({ variant: "secondary" })} data-testid="diet-checkin-photos">
        <CameraIcon aria-hidden="true" size={14} weight="duotone" />
        {empty ? "Adicionar fotos" : "Adicionar ou trocar"}
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title="Fotos do check-in" description={`Do check-in de ${formatDateShort(checkIn.date)}. Trocar uma foto apaga o arquivo anterior.`} testId="diet-checkin-photos-dialog">
        {open ? <CheckInPhotosForm checkIn={checkIn} onClose={() => setOpen(false)} onDone={feedback.done} /> : null}
      </DialogShell>
      {feedback.toast}
    </>
  );
}

function CheckInPhotosForm({ checkIn, onClose, onDone }: { checkIn: DietCheckInView; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const [photos, setPhotos] = useState<ChosenPhotos>({});
  const [fasted, setFasted] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  // O id de cada foto nova nasce uma vez: tentar de novo depois de uma falha não duplica as que já subiram.
  const [newIds] = useState(() => Object.fromEntries(POSES.map((pose) => [pose, randomId()])));
  const savedOf = (pose: string) => checkIn.photos.find((photo) => photo.pose === pose);
  const chosen = POSES.filter((pose) => photos[pose]);
  const adding = chosen.some((pose) => !savedOf(pose));

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (chosen.length === 0) {
      setError("Escolha ao menos uma foto.");
      return;
    }

    setError(null);
    startSaving(async () => {
      for (const pose of chosen) {
        const saved = savedOf(pose);
        // Trocar o arquivo mantém a data, o jejum e a observação da foto.
        const fields = saved
          ? { id: saved.id, checkInId: checkIn.id, takenOn: saved.takenOn, pose, fasted: saved.fasted, notes: saved.notes }
          : { id: newIds[pose], checkInId: checkIn.id, takenOn: checkIn.date, pose, fasted };
        const upload = await uploadPhoto(fields, photos[pose]!);

        if (!upload.ok) {
          setError(`A foto (${POSE_LABELS[pose]}) não subiu: ${upload.message}`);
          return;
        }
      }

      onDone({ ok: true, message: chosen.length === 1 ? "Foto salva." : `${chosen.length} fotos salvas.` });
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-4 sm:px-6">
        <PosePicker photos={photos} saved={checkIn.photos.map((photo) => photo.pose)} onPick={(pose, file) => setPhotos((current) => ({ ...current, [pose]: file }))} />
        {adding ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={fasted} onChange={(event) => setFasted(event.target.checked)} />
            Fotos novas em jejum
          </label>
        ) : null}
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------- evento

export function EventActions({ event }: { event: DietEventView }) {
  const name = `${EVENT_CATEGORY_LABELS[event.category]} de ${formatDateShort(event.date)}`;

  return (
    <span className="ml-auto flex items-center">
      <EditDialogButton label={`Editar o evento ${name}`} title="Editar evento" description="Aparece no gráfico de peso." testId="diet-edit-event">
        {(close, done) => <EventForm today={event.date} initial={event} onClose={close} onDone={done} />}
      </EditDialogButton>
      <DeleteRecordButton label={`Apagar o evento ${name}`} title="Apagar evento" description={`O evento "${event.description}" será apagado. Não dá para desfazer.`} run={() => deleteEventAction({ id: event.id })} testId="diet-delete-event" />
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------- dieta

/** Corrigir os dados de uma dieta e apagá-la (com as refeições, os ajustes e o PDF). */
export function PlanManageButtons({ plan, today }: { plan: DietPlanDetail; today: string }) {
  const label = plan.summary.label;

  return (
    <span className="flex items-center">
      <EditDialogButton label={`Editar os dados da dieta ${label}`} title={`Editar a dieta ${label}`} description="Os dados e o PDF. As refeições e os macros não mudam aqui." testId="diet-edit-plan">
        {(close, done) => <PlanForm today={today} initial={plan} onClose={close} onDone={done} />}
      </EditDialogButton>
      <DeleteRecordButton
        label={`Apagar a dieta ${label}`}
        title="Apagar dieta"
        description={`A dieta ${label}, as refeições, os ajustes e o PDF serão apagados. Não dá para desfazer.`}
        run={() => deletePlanAction({ id: plan.summary.id })}
        testId="diet-delete-plan"
      />
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------- ajuste

function AdjustmentForm({ planId, today, initial, onClose, onDone }: { planId: string; today: string; initial?: DietAdjustmentView; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const [id] = useState(() => initial?.id ?? randomId());
  const [date, setDate] = useState(initial?.date ?? today);
  const [kind, setKind] = useState(initial?.kind ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      const result = await saveAdjustmentAction({ id, planId, date, kind, description });
      if (!result.ok) return setError(result.message);
      onDone(result);
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <div className="space-y-4 px-5 py-4 sm:px-6">
        <Grid>
          <Field label="Data">
            <DatePicker value={date} onChange={setDate} min="2000-01-01" aria-label="Data do ajuste" />
          </Field>
          <Field label="Tipo (ex.: Troca de alimento)">
            <input value={kind} onChange={(event) => setKind(event.target.value)} maxLength={160} className={inputClass} data-testid="diet-adjustment-kind" />
          </Field>
        </Grid>
        <Field label="O que mudou">
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} className={field({ size: "area" })} data-testid="diet-adjustment-description" />
        </Field>
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

/** "Novo ajuste" no cabeçalho da seção de ajustes da dieta. */
export function NewAdjustmentButton({ planId, today }: { planId: string; today: string }) {
  const feedback = useFeedback();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setKey((value) => value + 1);
          setOpen(true);
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
        data-testid="diet-new-adjustment"
      >
        <PlusIcon aria-hidden="true" size={12} weight="bold" />
        Novo ajuste
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title="Novo ajuste" description="O que o profissional mudou sem mandar uma dieta nova." testId="diet-adjustment-dialog">
        <AdjustmentForm key={key} planId={planId} today={today} onClose={() => setOpen(false)} onDone={feedback.done} />
      </DialogShell>
      {feedback.toast}
    </>
  );
}

export function AdjustmentActions({ planId, adjustment }: { planId: string; adjustment: DietAdjustmentView }) {
  const name = `de ${formatDateShort(adjustment.date)}`;

  return (
    <span className="ml-auto flex shrink-0 items-center">
      <EditDialogButton label={`Editar o ajuste ${name}`} title="Editar ajuste" testId="diet-edit-adjustment">
        {(close, done) => <AdjustmentForm planId={planId} today={adjustment.date} initial={adjustment} onClose={close} onDone={done} />}
      </EditDialogButton>
      <DeleteRecordButton label={`Apagar o ajuste ${name}`} title="Apagar ajuste" description={`O ajuste ${name} será apagado. Não dá para desfazer.`} run={() => deleteAdjustmentAction({ id: adjustment.id })} testId="diet-delete-adjustment" />
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------- fase

const PHASE_KINDS = Object.keys(PHASE_KIND_LABELS) as (keyof typeof PHASE_KIND_LABELS)[];

function PhaseForm({ today, initial, onClose, onDone }: { today: string; initial?: DietPhaseView; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const [id] = useState(() => initial?.id ?? randomId());
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<string>(initial?.kind ?? "CUTTING");
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      const result = await savePhaseAction({ id, name, kind, startDate, endDate: endDate || null, notes });
      if (!result.ok) return setError(result.message);
      onDone(result);
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <div className="space-y-4 px-5 py-4 sm:px-6">
        <Grid>
          <Field label="Nome">
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className={inputClass} data-testid="diet-phase-name" />
          </Field>
          <Field label="Tipo">
            <Picker options={PHASE_KINDS.map((value) => ({ value, label: PHASE_KIND_LABELS[value] }))} value={kind} onValueChange={setKind} aria-label="Tipo da fase" />
          </Field>
        </Grid>
        <Grid>
          <Field label="Início">
            <DatePicker value={startDate} onChange={setStartDate} min="2000-01-01" aria-label="Início da fase" />
          </Field>
          <Field label="Fim (vazio: em andamento)">
            <DatePicker value={endDate} onChange={setEndDate} min="2000-01-01" aria-label="Fim da fase" clearable />
          </Field>
        </Grid>
        <Field label="Observações">
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} className={field({ size: "area" })} />
        </Field>
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

/** As fases (cutting, bulking…) da Visão geral, com criar, corrigir e apagar. */
export function PhasesSection({ phases, today }: { phases: DietPhaseView[]; today: string }) {
  const feedback = useFeedback();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const sorted = [...phases].sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <section aria-label="Fases" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7" data-testid="diet-phases">
      <header className="mb-4 flex items-center gap-3">
        <h2 className="text-base font-semibold tracking-[-0.025em]">Fases</h2>
        <button
          type="button"
          onClick={() => {
            setKey((value) => value + 1);
            setOpen(true);
          }}
          className={cn(headerButton({ variant: "secondary" }), "ml-auto")}
          data-testid="diet-new-phase"
        >
          <PlusIcon aria-hidden="true" size={14} weight="bold" />
          Nova fase
        </button>
      </header>
      {sorted.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma fase cadastrada.</p> : null}
      <ul className="divide-y divide-border/60">
        {sorted.map((phase) => (
          <li key={phase.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm" data-testid="diet-phase">
            <span className="font-semibold">{phase.name}</span>
            <Badge tone="neutral">{PHASE_KIND_LABELS[phase.kind]}</Badge>
            <span className="font-mono text-xs text-muted-foreground">
              {formatDateShort(phase.startDate)} a {phase.endDate ? formatDateShort(phase.endDate) : "em andamento"}
            </span>
            <span className="ml-auto flex items-center">
              <EditDialogButton label={`Editar a fase ${phase.name}`} title="Editar fase" testId="diet-edit-phase">
                {(close, done) => <PhaseForm today={today} initial={phase} onClose={close} onDone={done} />}
              </EditDialogButton>
              <DeleteRecordButton label={`Apagar a fase ${phase.name}`} title="Apagar fase" description={`A fase ${phase.name} será apagada. Os check-ins e as dietas ficam.`} run={() => deletePhaseAction({ id: phase.id })} testId="diet-delete-phase" />
            </span>
          </li>
        ))}
      </ul>
      <DialogShell open={open} onOpenChange={setOpen} title="Nova fase" description="Cutting, bulking, manutenção… aparece como faixa no gráfico de peso." testId="diet-phase-dialog">
        <PhaseForm key={key} today={today} onClose={() => setOpen(false)} onDone={feedback.done} />
      </DialogShell>
      {feedback.toast}
    </section>
  );
}
