"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CaretLeftIcon, CaretRightIcon, PencilSimpleIcon, TrashIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type KeyboardEvent, type PointerEvent } from "react";

import { deletePhotoAction, updatePhotoAction } from "@/app/actions/diet";
import { DatePicker } from "@/components/ui/date-picker";
import { Picker } from "@/components/ui/picker";
import { cn } from "@/lib/utils";
import { inputClass } from "@/modules/portfolio/ui/edit-dialogs";
import type { DietPhotoView } from "@/modules/diet/application/get-diet-view";
import { formatDateLong, formatDateShort } from "@/modules/diet/domain/dates";
import { photoUrl, POSE_LABELS, POSE_ORDER } from "@/modules/diet/ui/diet-format";

// Duas colunas de fotos, pose a pose (spec 137): o começo e o fim de um check-in, ou dois check-ins na Comparação. A
// pose que falta num lado fica vazia. Tocar numa foto abre as duas séries em tela cheia, uma foto por arrastada: frente de um, frente do outro, perfil de um, perfil do outro… As fotos são servidas pela rota da área (sessão e
// dono conferidos).

export type PhotoSide = { title: string; photos: DietPhotoView[]; empty?: string };
type Slide = { photo: DietPhotoView; side: string };

export function PhotoComparison({ left, right }: { left: PhotoSide; right: PhotoSide }) {
  const [opened, setOpened] = useState<number | null>(null);
  const sides = [left, right];
  const rows = POSE_ORDER.map((pose) => ({ pose, pair: sides.map((side) => side.photos.find((photo) => photo.pose === pose) ?? null) })).filter((row) => row.pair.some(Boolean));
  const slides: Slide[] = rows.flatMap((row) => row.pair.flatMap((photo, index) => (photo ? [{ photo, side: sides[index].title }] : [])));

  return (
    <div className="space-y-4" data-testid="diet-photo-comparison">
      <div className="grid grid-cols-2 gap-3 text-[length:var(--fs-11)] text-muted-foreground">
        {sides.map((side) => (
          <p key={side.title}>
            <span className="font-semibold text-foreground">{side.title}</span>
            {side.photos[0] ? ` · ${formatDateShort(side.photos[0].takenOn)}` : ` · ${side.empty ?? "sem fotos"}`}
          </p>
        ))}
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Sem fotos.</p> : null}
      {rows.map(({ pose, pair }) => (
        <figure key={pose}>
          <figcaption className="mb-2 text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{POSE_LABELS[pose]}</figcaption>
          <div className="grid grid-cols-2 gap-3">
            {pair.map((photo, index) =>
              photo ? (
                <button
                  key={index}
                  type="button"
                  onClick={() => setOpened(slides.findIndex((slide) => slide.photo.id === photo.id && slide.side === sides[index].title))}
                  aria-label={`Ampliar ${POSE_LABELS[pose]}, ${formatDateLong(photo.takenOn)}`}
                  className="block cursor-zoom-in overflow-hidden rounded-xl border border-border bg-background/60 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- arquivo privado servido pela rota com sessão; sem otimização da Vercel */}
                  <img src={photoUrl(photo.id)} alt={`${POSE_LABELS[pose]}, ${formatDateLong(photo.takenOn)}`} loading="lazy" className="aspect-[3/4] w-full object-cover" />
                </button>
              ) : (
                <div key={index} className="grid aspect-[3/4] place-items-center rounded-xl border border-dashed border-border text-[length:var(--fs-11)] text-muted-foreground">
                  sem foto
                </div>
              ),
            )}
          </div>
        </figure>
      ))}
      <Dialog.Root open={opened !== null} onOpenChange={(open) => (open ? null : setOpened(null))}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xl transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Dialog.Popup className="fixed inset-0 z-50 flex flex-col outline-none transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" data-testid="diet-photo-viewer">
            {opened !== null ? <Viewer slides={slides} start={opened} onDeleted={() => setOpened(null)} /> : null}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

const roundButton =
  "grid size-11 shrink-0 place-items-center rounded-full border border-border bg-card/80 text-foreground outline-none transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-30";

/** Quanto arrastar para trocar de foto: uma parte da largura, ou um gesto rápido mesmo que curto. */
const SWIPE = { share: 0.15, speed: 0.3, flick: 12 };

type Drag = { id: number; x: number; y: number; dx: number; lastX: number; lastTime: number; speed: number; horizontal: boolean };

/**
 * Uma foto por vez, sempre no mesmo lugar, para a diferença aparecer ao trocar. No celular a foto ocupa a tela toda; no
 * computador fica numa moldura 3:4 no centro. A foto acompanha o dedo e, ao soltar, vai para a vizinha ou volta: uma
 * arrastada anda uma foto só, como no Instagram (pedido do usuário). Também há as setas da tela e do teclado.
 */
function Viewer({ slides, start, onDeleted }: { slides: Slide[]; start: number; onDeleted: () => void }) {
  const router = useRouter();
  const track = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const [index, setIndex] = useState(start);
  const [zoomed, setZoomed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removing, startRemoving] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const { photo, side } = slides[index];

  // Direto no elemento: durante o gesto, a foto segue o dedo sem renderizar a cada movimento.
  const place = (node: HTMLDivElement, position: number, offset = 0, animate = true) => {
    node.style.transitionDuration = animate ? "" : "0ms";
    node.style.transform = `translate3d(calc(${-100 * position}% + ${offset}px), 0, 0)`;
  };

  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      track.current = node;
      if (node) place(node, start, 0, false);
    },
    [start],
  );

  // Com a pinça ampliada, o dedo move a foto ampliada, e não troca de foto.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setZoomed(viewport.scale > 1.01);
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);

  const show = (position: number) => {
    const next = Math.min(slides.length - 1, Math.max(0, position));
    if (track.current) place(track.current, next);
    setIndex(next);
  };

  const onPointerDown = (event: PointerEvent) => {
    // O segundo dedo é uma pinça: desiste da arrastada.
    if (drag.current || zoomed) {
      if (drag.current) show(index);
      drag.current = null;
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, lastX: event.clientX, lastTime: event.timeStamp, speed: 0, horizontal: false };
  };

  const onPointerMove = (event: PointerEvent) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId || !track.current) return;
    current.dx = event.clientX - current.x;

    if (!current.horizontal) {
      if (Math.abs(current.dx) < 6 || Math.abs(current.dx) < Math.abs(event.clientY - current.y)) return;
      current.horizontal = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }

    const elapsed = event.timeStamp - current.lastTime;
    if (elapsed > 0) current.speed = (event.clientX - current.lastX) / elapsed;
    current.lastX = event.clientX;
    current.lastTime = event.timeStamp;
    // Na primeira e na última, a foto resiste em vez de sair da tela.
    const blocked = (index === 0 && current.dx > 0) || (index === slides.length - 1 && current.dx < 0);
    place(track.current, index, blocked ? current.dx * 0.25 : current.dx, false);
  };

  const onPointerEnd = (event: PointerEvent) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    if (!current.horizontal || !track.current) return;

    const direction = current.dx < 0 ? 1 : -1;
    const far = Math.abs(current.dx) > track.current.clientWidth * SWIPE.share;
    const quick = Math.abs(current.dx) > SWIPE.flick && Math.abs(current.speed) > SWIPE.speed && current.speed < 0 === current.dx < 0;
    show(event.type !== "pointercancel" && (far || quick) ? index + direction : index);
  };

  // Apaga só esta foto (o check-in e as outras ficam). Sem desfazer: o arquivo sai do armazenamento.
  const remove = () =>
    startRemoving(async () => {
      const result = await deletePhotoAction({ id: photo.id });
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      router.refresh();
      onDeleted();
    });

  const onKeyDown = (event: KeyboardEvent) => {
    // Digitando nos campos de corrigir a foto, as setas não trocam de foto.
    if ((event.target as HTMLElement).closest("[data-photo-edit]")) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    show(index + (event.key === "ArrowLeft" ? -1 : 1));
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col max-sm:bg-black" onKeyDown={onKeyDown}>
      <header className="z-10 flex items-center gap-3 px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-3 max-sm:absolute max-sm:inset-x-0 max-sm:top-0 max-sm:bg-linear-to-b max-sm:from-black/75 max-sm:to-transparent max-sm:pb-10 sm:px-6">
        <div className="min-w-0">
          <Dialog.Title className="truncate text-base font-semibold tracking-[-0.02em]">{POSE_LABELS[photo.pose]}</Dialog.Title>
          <Dialog.Description className="text-xs text-muted-foreground max-sm:text-foreground/80" aria-live="polite">
            <span className="font-semibold text-foreground">{side}</span> · {formatDateShort(photo.takenOn)}
          </Dialog.Description>
        </div>
        <span className="ml-auto font-mono text-xs text-muted-foreground max-sm:text-foreground/80" data-testid="diet-photo-position">
          {index + 1} / {slides.length}
        </span>
        <button
          type="button"
          aria-label="Corrigir os dados desta foto"
          onClick={() => {
            setConfirming(false);
            setEditing(true);
          }}
          className={roundButton}
          data-testid="diet-photo-edit"
        >
          <PencilSimpleIcon aria-hidden="true" size={16} weight="duotone" />
        </button>
        <button
          type="button"
          aria-label="Apagar esta foto"
          onClick={() => {
            setProblem(null);
            setEditing(false);
            setConfirming(true);
          }}
          className={roundButton}
          data-testid="diet-photo-delete"
        >
          <TrashIcon aria-hidden="true" size={16} weight="duotone" />
        </button>
        <Dialog.Close aria-label="Fechar" className={roundButton}>
          <XIcon aria-hidden="true" size={16} weight="bold" />
        </Dialog.Close>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={attach}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          className={cn("flex h-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none [-webkit-touch-callout:none] motion-reduce:transition-none", zoomed ? "touch-auto" : "touch-pan-y touch-pinch-zoom")}
          data-testid="diet-photo-track"
        >
          {slides.map((slide, position) => (
            <div
              key={`${slide.side}-${slide.photo.id}`}
              aria-hidden={position !== index}
              className="grid h-full w-full shrink-0 [container-type:size] place-items-center sm:px-20 sm:pb-4"
            >
              <div className="overflow-hidden max-sm:size-full sm:aspect-[3/4] sm:w-[min(100cqw,75cqh)] sm:rounded-2xl sm:border sm:border-border sm:bg-card">
                {/* eslint-disable-next-line @next/next/no-img-element -- arquivo privado servido pela rota com sessão; sem otimização da Vercel */}
                <img src={photoUrl(slide.photo.id)} alt={`${POSE_LABELS[slide.photo.pose]}, ${slide.side}, ${formatDateLong(slide.photo.takenOn)}`} draggable={false} className="size-full object-cover sm:object-contain" />
              </div>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => show(index - 1)} disabled={index === 0} aria-label="Foto anterior" className={`${roundButton} absolute top-1/2 left-4 -translate-y-1/2 max-sm:hidden`}>
          <CaretLeftIcon aria-hidden="true" size={16} weight="bold" />
        </button>
        {editing ? (
          <PhotoEditPanel
            key={photo.id}
            photo={photo}
            onClose={() => setEditing(false)}
            onSaved={() => {
              router.refresh();
              setEditing(false);
            }}
          />
        ) : null}
        {confirming ? (
          <div role="alertdialog" aria-label="Apagar foto" className="absolute inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-20 mx-auto max-w-md space-y-3 rounded-2xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur-xl" data-testid="diet-photo-delete-confirm">
            <p className="text-sm">
              Apagar a foto de <span className="font-semibold">{POSE_LABELS[photo.pose]}</span> de {formatDateLong(photo.takenOn)}? O arquivo sai do armazenamento e não dá para desfazer.
            </p>
            {problem ? (
              <p role="alert" className="text-xs text-destructive">
                {problem}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(false)} disabled={removing} className="h-9 rounded-lg border border-border px-3 text-xs font-medium outline-none transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40">
                Cancelar
              </button>
              <button type="button" onClick={remove} disabled={removing} className="h-9 rounded-lg bg-destructive/15 px-3 text-xs font-semibold text-destructive outline-none transition-colors hover:bg-destructive/25 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40" data-testid="diet-photo-delete-confirm-button">
                {removing ? "Apagando…" : "Apagar foto"}
              </button>
            </div>
          </div>
        ) : null}
        <button type="button" onClick={() => show(index + 1)} disabled={index === slides.length - 1} aria-label="Próxima foto" className={`${roundButton} absolute top-1/2 right-4 -translate-y-1/2 max-sm:hidden`}>
          <CaretRightIcon aria-hidden="true" size={16} weight="bold" />
        </button>
      </div>
    </div>
  );
}

const POSE_OPTIONS = POSE_ORDER.map((value) => ({ value, label: POSE_LABELS[value] }));

/** Corrige a data, a pose, o jejum e a observação de uma foto, sem trocar o arquivo. */
function PhotoEditPanel({ photo, onClose, onSaved }: { photo: DietPhotoView; onClose: () => void; onSaved: () => void }) {
  const [takenOn, setTakenOn] = useState<string>(photo.takenOn);
  const [pose, setPose] = useState<string>(photo.pose);
  const [fasted, setFasted] = useState(photo.fasted ?? false);
  const [notes, setNotes] = useState(photo.notes ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const save = () =>
    startSaving(async () => {
      const result = await updatePhotoAction({ id: photo.id, checkInId: photo.checkInId, takenOn, pose, fasted: photo.fasted === null && !fasted ? null : fasted, notes });
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      onSaved();
    });

  return (
    <div role="dialog" aria-label="Corrigir foto" data-photo-edit className="absolute inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-20 mx-auto max-w-md space-y-3 rounded-2xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur-xl" data-testid="diet-photo-edit-panel">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-[length:var(--fs-11)] text-muted-foreground">
          Data
          <DatePicker value={takenOn} onChange={setTakenOn} min="2000-01-01" aria-label="Data da foto" />
        </label>
        <div className="text-[length:var(--fs-11)] text-muted-foreground">
          Pose
          <Picker options={POSE_OPTIONS} value={pose} onValueChange={setPose} aria-label="Pose da foto" />
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={fasted} onChange={(event) => setFasted(event.target.checked)} />
        Em jejum
      </label>
      <input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={200} aria-label="Observação da foto" placeholder="Observação" className={inputClass} />
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={saving} className="h-9 rounded-lg border border-border px-3 text-xs font-medium outline-none transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40">
          Cancelar
        </button>
        <button type="button" onClick={save} disabled={saving} className="h-9 rounded-lg bg-primary/15 px-3 text-xs font-semibold text-primary outline-none transition-colors hover:bg-primary/25 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40" data-testid="diet-photo-edit-save">
          {saving ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </div>
  );
}
