"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CalendarPlusIcon, CameraIcon, FilePdfIcon, PlusIcon, TrashIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";

import { deleteCheckInAction, removePlanFileAction, saveCheckInAction, saveEventAction, saveItemMacrosAction, savePlanAction, type DietActionResult } from "@/app/actions/diet";
import { headerButton } from "@/components/product/page-controls";
import { DatePicker } from "@/components/ui/date-picker";
import { field } from "@/components/ui/field";
import { Picker } from "@/components/ui/picker";
import { randomId } from "@/lib/random-id";
import { cn } from "@/lib/utils";
import type { DietCheckInView, DietEventView, DietItemView, DietPlanDetail } from "@/modules/diet/application/get-diet-view";
import { isCatalogSource } from "@/modules/diet/domain/foods";
import { EVENT_CATEGORY_LABELS, POSE_LABELS, SOURCE_LABELS } from "@/modules/diet/ui/diet-format";
import { backdropClass, Field, inputClass, primaryButtonClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";
import { EditToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";

// Diálogos de registro da Dieta (spec 137): novo check-in (com as fotos das quatro poses), novo evento, nova dieta
// (com o PDF) e os macros de um item. O plano detalhado (refeições e itens) chega pelo MCP ou pela importação; aqui
// a tela cadastra os dados da dieta e corrige item a item. As fotos são reduzidas no navegador (lado maior até
// 2560 px, JPEG) antes de subir: o corpo de uma função na Vercel vai até ~4,5 MB.

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(560px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";


export function DialogShell({ open, onOpenChange, title, description, testId, wide = false, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; testId: string; wide?: boolean; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={cn(popupClass, wide && "w-[min(760px,calc(100vw-1.5rem))]")} data-testid={testId}>
          <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">{description}</Dialog.Description> : null}
            </div>
            <Dialog.Close
              aria-label="Fechar"
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <XIcon aria-hidden="true" size={14} weight="bold" />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Footer({ saving, error, onClose, label = "Salvar" }: { saving: boolean; error: string | null; onClose: () => void; label?: string }) {
  return (
    <footer className="border-t border-border/70 px-5 py-4 sm:px-6">
      {error ? (
        <p role="alert" className="mb-3 text-[length:var(--fs-11)] text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          Cancelar
        </button>
        <button type="submit" disabled={saving} className={primaryButtonClass} data-testid="diet-dialog-save">
          {saving ? "Salvando…" : label}
        </button>
      </div>
    </footer>
  );
}

export function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

/** Os botões de registro do cabeçalho e os diálogos, com o aviso do resultado. */
export function DietActions({ today }: { today: string }) {
  const router = useRouter();
  const sequence = useRef(0);
  const [toast, setToast] = useState<EditToastState | null>(null);
  const [open, setOpen] = useState<"checkIn" | "event" | "plan" | null>(null);
  const [key, setKey] = useState(0);

  const show = (dialog: "checkIn" | "event" | "plan") => {
    setKey((value) => value + 1);
    setOpen(dialog);
  };
  const done = useCallback(
    (result: DietActionResult) => {
      setToast({ id: ++sequence.current, tone: result.ok ? "success" : "error", message: result.message });
      if (result.ok) router.refresh();
    },
    [router],
  );
  const close = () => setOpen(null);

  return (
    <>
      <button type="button" onClick={() => show("event")} className={headerButton({ variant: "secondary" })} data-testid="diet-new-event">
        <CalendarPlusIcon aria-hidden="true" size={14} weight="duotone" />
        Evento
      </button>
      <button type="button" onClick={() => show("plan")} className={headerButton({ variant: "secondary" })} data-testid="diet-new-plan">
        <FilePdfIcon aria-hidden="true" size={14} weight="duotone" />
        Nova dieta
      </button>
      <button type="button" onClick={() => show("checkIn")} className={headerButton({ variant: "primary" })} data-testid="diet-new-checkin">
        <PlusIcon aria-hidden="true" size={14} weight="bold" />
        Novo check-in
      </button>

      <DialogShell open={open === "checkIn"} onOpenChange={(value) => !value && close()} title="Novo check-in" description="O relato no formato pedido pelo profissional e as fotos." testId="diet-checkin-dialog">
        <CheckInForm key={key} today={today} onClose={close} onDone={done} />
      </DialogShell>
      <DialogShell open={open === "event"} onOpenChange={(value) => !value && close()} title="Novo evento" description="Doença, lesão, viagem… aparece no gráfico de peso." testId="diet-event-dialog">
        <EventForm key={key} today={today} onClose={close} onDone={done} />
      </DialogShell>
      <DialogShell open={open === "plan"} onOpenChange={(value) => !value && close()} title="Nova dieta" description="Os dados da dieta e o PDF. As refeições e os macros podem vir pelo assistente (MCP)." testId="diet-plan-dialog">
        <PlanForm key={key} today={today} onClose={close} onDone={done} />
      </DialogShell>

      <EditToast toast={toast} onDismiss={() => setToast(null)} onUndo={() => undefined} undoing={false} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------------- fotos

export const POSES = ["FRONT", "LEFT", "BACK", "RIGHT"] as const;
const MAX_SIDE = 2560;

async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("foto"))), "image/jpeg", 0.88));
  } catch {
    // O navegador não abriu o formato (HEIC fora do Safari): segue o original, e o servidor confere o tipo.
    return file;
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

async function postJson(url: string, body: unknown): Promise<DietActionResult> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = (await response.json().catch(() => null)) as DietActionResult | null;
    return result ?? { ok: false, message: response.status === 413 ? "Arquivo grande demais." : "Não foi possível enviar o arquivo." };
  } catch {
    return { ok: false, message: "Não foi possível falar com o aplicativo. Tente de novo." };
  }
}

export async function uploadPhoto(photo: { id: string; checkInId: string | null; takenOn: string; pose: string; fasted: boolean | null; notes?: string | null }, file: File) {
  return postJson("/api/dieta/fotos", { photo, data: await toBase64(await shrinkPhoto(file)) });
}

export type ChosenPhotos = Partial<Record<(typeof POSES)[number], File>>;

/** As quatro poses, uma foto em cada. `saved` marca as que o check-in já tem: escolher outra troca o arquivo. */
export function PosePicker({ photos, saved = [], onPick }: { photos: ChosenPhotos; saved?: readonly string[]; onPick: (pose: (typeof POSES)[number], file: File | undefined) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {POSES.map((pose) => (
        <label
          key={pose}
          className={cn(
            "flex h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center text-[length:var(--fs-11)] focus-within:ring-2 focus-within:ring-ring/50",
            photos[pose] ? "border-primary/50 text-primary" : "border-border text-muted-foreground",
          )}
        >
          <CameraIcon aria-hidden="true" size={18} weight="duotone" />
          {photos[pose] ? "Escolhida" : POSE_LABELS[pose]}
          {saved.includes(pose) && !photos[pose] ? <span className="text-[length:var(--fs-10)]">trocar</span> : null}
          <input type="file" accept="image/*" className="sr-only" aria-label={`${saved.includes(pose) ? "Trocar a foto" : "Foto"}: ${POSE_LABELS[pose]}`} onChange={(event) => onPick(pose, event.target.files?.[0])} />
        </label>
      ))}
    </div>
  );
}

export async function uploadPlanFile(planId: string, file: File) {
  return postJson(`/api/dieta/planos/${planId}/arquivo`, { name: file.name, data: await toBase64(file) });
}

// ---------------------------------------------------------------------------------------------------- check-in

const HUNGER_TYPES = [
  ["geral", "Geral"],
  ["alto", "Dia alto"],
  ["medio", "Dia médio"],
  ["baixo", "Dia baixo"],
  ["treino", "Dia de treino"],
  ["sem_treino", "Dia sem treino"],
] as const;

function Area({ label, value, onChange, testId }: { label: string; value: string; onChange: (value: string) => void; testId?: string }) {
  return (
    <Field label={label}>
      <textarea value={value} onChange={(event) => onChange(event.target.value)} rows={2} className={field({ size: "area" })} data-testid={testId} />
    </Field>
  );
}

const asText = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value).replace(".", ","));

/** Novo check-in (com as fotos) ou, com `initial`, a correção de um salvo; as fotos de um check-in salvo se tratam uma a uma no visualizador. */
export function CheckInForm({ today, initial, onClose, onDone }: { today: string; initial?: DietCheckInView; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const [id] = useState(() => initial?.id ?? randomId());
  const [date, setDate] = useState(initial?.date ?? today);
  const [weight, setWeight] = useState(asText(initial?.weightKg));
  const [approx, setApprox] = useState(initial?.weightApprox ?? false);
  const [diet, setDiet] = useState(asText(initial?.adherenceDiet));
  const [training, setTraining] = useState(asText(initial?.adherenceTraining));
  const [note, setNote] = useState(initial?.adherenceNote ?? "");
  const [freeMeals, setFreeMeals] = useState(initial?.freeMeals ?? "");
  const [hunger, setHunger] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial?.hunger ?? {}).map(([key, value]) => [key, String(value)])));
  const [digestion, setDigestion] = useState(initial?.digestion ?? "");
  const [sleep, setSleep] = useState(initial?.sleep ?? "");
  const [gut, setGut] = useState(initial?.gut ?? "");
  const [performance, setPerformance] = useState(initial?.training ?? "");
  const [extra, setExtra] = useState(initial?.extra ?? "");
  const [fasted, setFasted] = useState(true);
  const [photos, setPhotos] = useState<ChosenPhotos>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const hungerEntries = Object.entries(hunger).filter(([, value]) => value.trim() !== "");

    if (hungerEntries.some(([, value]) => !/^(10|[0-9])$/.test(value.trim()))) {
      setError("A fome vai de 0 a 10.");
      return;
    }

    startSaving(async () => {
      const result = await saveCheckInAction({
        id,
        date,
        weightKg: weight,
        weightApprox: approx,
        adherenceDiet: diet,
        adherenceTraining: training,
        adherenceNote: note,
        freeMeals,
        hunger: Object.fromEntries(hungerEntries.map(([key, value]) => [key, Number(value)])),
        digestion,
        sleep,
        gut,
        training: performance,
        extra,
        // A mensagem original do relato não aparece na tela: sem isto, corrigir o check-in a apagaria.
        report: initial?.report ?? null,
      });

      if (!result.ok) {
        setError(result.message);
        return;
      }

      for (const pose of initial ? [] : POSES) {
        const file = photos[pose];
        if (!file) continue;
        const upload = await uploadPhoto({ id: randomId(), checkInId: id, takenOn: date, pose, fasted }, file);
        if (!upload.ok) {
          onDone({ ok: false, message: `Check-in salvo, mas a foto (${POSE_LABELS[pose]}) não subiu: ${upload.message}` });
          onClose();
          return;
        }
      }

      onDone(result);
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        <Grid>
          <Field label="Data">
            <DatePicker value={date} onChange={setDate} max={initial ? undefined : today} min="2000-01-01" aria-label="Data do check-in" />
          </Field>
          <Field label="Peso atual em jejum (kg)">
            <input value={weight} onChange={(event) => setWeight(event.target.value)} inputMode="decimal" className={cn(inputClass, "font-mono")} data-testid="diet-checkin-weight" />
          </Field>
        </Grid>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={approx} onChange={(event) => setApprox(event.target.checked)} />
          Peso aproximado (não pesei em jejum)
        </label>

        <fieldset className="space-y-4 rounded-xl border border-border/70 p-3">
          <legend className="px-1 text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Dieta</legend>
          <Grid>
            <Field label="Quanto seguiu a dieta (0 a 10)">
              <input value={diet} onChange={(event) => setDiet(event.target.value)} inputMode="decimal" className={cn(inputClass, "font-mono")} data-testid="diet-checkin-adherence" />
            </Field>
            <Field label="E os treinos (0 a 10)">
              <input value={training} onChange={(event) => setTraining(event.target.value)} inputMode="decimal" className={cn(inputClass, "font-mono")} />
            </Field>
          </Grid>
          <Area label="Explique caso não foi um 10" value={note} onChange={setNote} />
          <Area label="Fez refeição livre? Se sim, qual?" value={freeMeals} onChange={setFreeMeals} />
          <div>
            <span className="mb-1 block text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Nível de fome (0 a 10), por tipo de dia</span>
            <div className="grid grid-cols-3 gap-2">
              {HUNGER_TYPES.map(([key, label]) => (
                <label key={key} className="text-[length:var(--fs-11)] text-muted-foreground">
                  {label}
                  <input
                    value={hunger[key] ?? ""}
                    onChange={(event) => setHunger((current) => ({ ...current, [key]: event.target.value }))}
                    inputMode="numeric"
                    aria-label={`Fome: ${label}`}
                    className={cn(inputClass, "mt-1 font-mono")}
                  />
                </label>
              ))}
            </div>
          </div>
          <Area label="Problemas de digestão com alguma refeição" value={digestion} onChange={setDigestion} />
        </fieldset>

        <Area label="Qualidade do sono" value={sleep} onChange={setSleep} />
        <Area label="Intestino" value={gut} onChange={setGut} />
        <Area label="Performance no treino (pump, energia…)" value={performance} onChange={setPerformance} />
        <Area label="Observação adicional" value={extra} onChange={setExtra} testId="diet-checkin-extra" />

        {initial ? null : (
        <fieldset className="rounded-xl border border-border/70 p-3">
          <legend className="px-1 text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Fotos</legend>
          <PosePicker photos={photos} onPick={(pose, file) => setPhotos((current) => ({ ...current, [pose]: file }))} />
          <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={fasted} onChange={(event) => setFasted(event.target.checked)} />
            Fotos em jejum
          </label>
        </fieldset>
        )}
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------- evento

const CATEGORIES = ["HEALTH", "INJURY", "TRAVEL", "FAMILY", "SOCIAL", "OTHER"] as const;

export function EventForm({ today, initial, onClose, onDone }: { today: string; initial?: DietEventView; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const [id] = useState(() => initial?.id ?? randomId());
  const [date, setDate] = useState(initial?.date ?? today);
  const [category, setCategory] = useState<string>(initial?.category ?? "HEALTH");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      const result = await saveEventAction({ id, date, endDate: initial?.endDate ?? null, category, description });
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
            <DatePicker value={date} onChange={setDate} min="2000-01-01" aria-label="Data do evento" />
          </Field>
          <Field label="Tipo">
            <Picker options={CATEGORIES.map((value) => ({ value, label: EVENT_CATEGORY_LABELS[value] }))} value={category} onValueChange={setCategory} aria-label="Tipo do evento" />
          </Field>
        </Grid>
        <Field label="Descrição">
          <input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={280} className={inputClass} data-testid="diet-event-description" />
        </Field>
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------- dieta

/** Nova dieta (com o PDF) ou, com `initial`, a correção dos dados de uma salva; as refeições e os macros não mudam. */
export function PlanForm({ today, initial, onClose, onDone }: { today: string; initial?: DietPlanDetail; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const saved = initial?.summary;
  const [id] = useState(() => saved?.id ?? randomId());
  const [label, setLabel] = useState(saved?.label ?? "");
  const [title, setTitle] = useState(saved?.title ?? "");
  const [professional, setProfessional] = useState(saved?.professional ?? "");
  const [startDate, setStartDate] = useState(saved?.startDate ?? today);
  const [endDate, setEndDate] = useState(saved?.endDate ?? "");
  const [dayStructure, setDayStructure] = useState(saved?.dayStructure ?? "");
  const [cycle, setCycle] = useState(saved?.cycle ?? "");
  const [water, setWater] = useState(asText(saved?.waterLiters));
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [feedback, setFeedback] = useState(saved?.coachFeedback ?? "");
  const [cardio, setCardio] = useState(saved?.cardio ?? "");
  const [freeMealRule, setFreeMealRule] = useState(saved?.freeMealRule ?? "");
  const [next, setNext] = useState(saved?.nextCheckInOn ?? "");
  const [pdf, setPdf] = useState<File | null>(null);
  const [removePdf, setRemovePdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      const result = await savePlanAction({ id, label, title, professional, kind: saved?.kind, receivedOn: saved ? saved.receivedOn : today, startDate, endDate: endDate || null, sourceText: initial?.sourceText ?? null, dayStructure, cycle, waterLiters: water, notes, coachFeedback: feedback, cardio, freeMealRule, nextCheckInOn: next || null });
      if (!result.ok) return setError(result.message);

      if (pdf) {
        const upload = await uploadPlanFile(id, pdf);
        if (!upload.ok) {
          onDone({ ok: false, message: `Dieta salva, mas o PDF não subiu: ${upload.message}` });
          onClose();
          return;
        }
      } else if (removePdf) {
        const removal = await removePlanFileAction({ id });
        if (!removal.ok) {
          onDone({ ok: false, message: `Dieta salva, mas o PDF não foi removido: ${removal.message}` });
          onClose();
          return;
        }
      }

      onDone(result);
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
        <Grid>
          <Field label="Rótulo (ex.: D28)">
            <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={30} className={inputClass} data-testid="diet-plan-label" />
          </Field>
          <Field label="Início">
            <DatePicker value={startDate} onChange={setStartDate} min="2000-01-01" aria-label="Início da dieta" />
          </Field>
        </Grid>
        {saved ? (
          <Field label="Fim (vazio: vale até a véspera da próxima)">
            <DatePicker value={endDate} onChange={setEndDate} min="2000-01-01" aria-label="Fim da dieta" clearable />
          </Field>
        ) : null}
        <Field label="Título">
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} className={inputClass} />
        </Field>
        <Grid>
          <Field label="Profissional">
            <input value={professional} onChange={(event) => setProfessional(event.target.value)} maxLength={120} className={inputClass} />
          </Field>
          <Field label="Água (litros por dia)">
            <input value={water} onChange={(event) => setWater(event.target.value)} inputMode="decimal" className={cn(inputClass, "font-mono")} />
          </Field>
        </Grid>
        <Field label="Estrutura (ex.: 2 dias médio / 3 dias baixo)">
          <input value={dayStructure} onChange={(event) => setDayStructure(event.target.value)} maxLength={120} className={inputClass} />
        </Field>
        <Field label="Ciclo combinado">
          <input value={cycle} onChange={(event) => setCycle(event.target.value)} className={inputClass} />
        </Field>
        <Field label="Observações">
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className={field({ size: "area" })} />
        </Field>
        <fieldset className="space-y-4 rounded-xl border border-border/70 p-3">
          <legend className="px-1 text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">Orientações do profissional</legend>
          <Area label="Retorno sobre o shape" value={feedback} onChange={setFeedback} />
          <Grid>
            <Field label="Aeróbio">
              <input value={cardio} onChange={(event) => setCardio(event.target.value)} className={inputClass} />
            </Field>
            <Field label="Refeição livre combinada">
              <input value={freeMealRule} onChange={(event) => setFreeMealRule(event.target.value)} className={inputClass} />
            </Field>
          </Grid>
          <Field label="Próximo check-in">
            <DatePicker value={next} onChange={setNext} min="2000-01-01" aria-label="Próximo check-in" clearable />
          </Field>
        </fieldset>
        <label className={cn("flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed text-sm", pdf ? "border-primary/50 text-primary" : "border-border text-muted-foreground")}>
          <FilePdfIcon aria-hidden="true" size={18} weight="duotone" />
          {pdf ? pdf.name : saved?.hasFile ? "Trocar o PDF da dieta" : "Anexar o PDF da dieta"}
          <input type="file" accept="application/pdf" className="sr-only" aria-label="PDF da dieta" onChange={(event) => setPdf(event.target.files?.[0] ?? null)} />
        </label>
        {saved?.hasFile && !pdf ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={removePdf} onChange={(event) => setRemovePdf(event.target.checked)} data-testid="diet-plan-remove-pdf" />
            Remover o PDF ao salvar (não dá para desfazer; as refeições ficam)
          </label>
        ) : null}
        <p className="text-[length:var(--fs-11)] text-muted-foreground">
          {saved ? "As refeições e os macros não mudam aqui." : `Depois de salvar, peça ao assistente pelo MCP: "leia o PDF da dieta ${label || "nova"} e cadastre as refeições com os macros".`}
        </p>
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------- macros de um item

/** Número digitado: os de tabela e rótulo só entram pelo cadastro de alimentos (spec 139). */
const SOURCES = ["MANUAL", "PROFESSIONAL"] as const;

export function ItemMacrosDialog({ planId, item, open, onOpenChange, onDone }: { planId: string; item: DietItemView | null; open: boolean; onOpenChange: (open: boolean) => void; onDone: (result: DietActionResult) => void }) {
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title="Calorias e macros do item" description={item?.rawText ?? item?.food} testId="diet-item-dialog">
      {item ? <ItemMacrosForm key={item.id} planId={planId} item={item} onClose={() => onOpenChange(false)} onDone={onDone} /> : null}
    </DialogShell>
  );
}

function ItemMacrosForm({ planId, item, onClose, onDone }: { planId: string; item: DietItemView; onClose: () => void; onDone: (result: DietActionResult) => void }) {
  const initial = (value: number | undefined) => (value === undefined ? "" : String(value).replace(".", ","));
  const [kcal, setKcal] = useState(initial(item.macros?.kcal));
  const [protein, setProtein] = useState(initial(item.macros?.proteinG));
  const [carbs, setCarbs] = useState(initial(item.macros?.carbsG));
  const [fat, setFat] = useState(initial(item.macros?.fatG));
  const [source, setSource] = useState<string | null>(item.referenceSource === "PROFESSIONAL" ? "PROFESSIONAL" : "MANUAL");
  const [referenceName, setReferenceName] = useState(isCatalogSource(item.referenceSource) ? "" : (item.referenceName ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      const result = await saveItemMacrosAction({ planId, items: [{ id: item.id, kcal, proteinG: protein, carbsG: carbs, fatG: fat, referenceSource: source, referenceName }] });
      if (!result.ok) return setError(result.message);
      onDone(result);
      onClose();
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <div className="space-y-4 px-5 py-4 sm:px-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {(
            [
              ["Calorias", kcal, setKcal],
              ["Proteína (g)", protein, setProtein],
              ["Carboidrato (g)", carbs, setCarbs],
              ["Gordura (g)", fat, setFat],
            ] as const
          ).map(([label, value, setter]) => (
            <Field key={label} label={label}>
              <input value={value} onChange={(event) => setter(event.target.value)} inputMode="decimal" className={cn(inputClass, "font-mono")} />
            </Field>
          ))}
        </div>
        <Grid>
          <Field label="Fonte">
            <Picker options={SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }))} value={source} onValueChange={setSource} aria-label="Fonte" />
          </Field>
          <Field label="Nome na fonte">
            <input value={referenceName} onChange={(event) => setReferenceName(event.target.value)} maxLength={200} className={inputClass} />
          </Field>
        </Grid>
      </div>
      <Footer saving={saving} error={error} onClose={onClose} />
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------- apagar um check-in

/** A lixeira de um check-in, com confirmação: apagar leva as fotos dele e não tem desfazer. */
export function DeleteCheckInButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const sequence = useRef(0);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<EditToastState | null>(null);
  const [saving, startSaving] = useTransition();

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    startSaving(async () => {
      const result = await deleteCheckInAction({ id });
      setToast({ id: ++sequence.current, tone: result.ok ? "success" : "error", message: result.message });
      setOpen(false);
      if (result.ok) {
        router.push("/dieta/check-ins");
        router.refresh();
      }
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Apagar o check-in ${label}`}
        className={headerButton({ variant: "secondary" })}
        data-testid="diet-delete-checkin"
      >
        <TrashIcon aria-hidden="true" size={14} weight="duotone" />
      </button>
      <DialogShell open={open} onOpenChange={setOpen} title="Apagar check-in" description={`O check-in ${label} e as fotos dele serão apagados. Não dá para desfazer.`} testId="diet-delete-checkin-dialog">
        <form onSubmit={confirm}>
          <Footer saving={saving} error={null} onClose={() => setOpen(false)} label="Apagar" />
        </form>
      </DialogShell>
      <EditToast toast={toast} onDismiss={() => setToast(null)} onUndo={() => undefined} undoing={false} />
    </>
  );
}
