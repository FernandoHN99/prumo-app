"use client";

import { Dialog } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react/dist/ssr";

import { adornmentClass } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { backdropClass, inputClass, primaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// As premissas que quase não mudam na projeção (spec 124), num modal aberto pelo botão "Ajustes": o que se
// mexe para ver o resultado (horizonte ou meta, aporte e retorno) fica na própria tela.

export type ProjectionSettings = { growth: string; inflation: string; spread: string };

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(440px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

const FIELDS: { key: keyof ProjectionSettings; label: string; unit: string; hint: string }[] = [
  { key: "growth", label: "Reajuste anual do aporte", unit: "%", hint: "De 0 a 100. Ex.: o salário sobe e o aporte acompanha." },
  { key: "inflation", label: "Inflação (IPCA) anual", unit: "%", hint: "De 0 a 100. Usada nos valores de hoje." },
  { key: "spread", label: "Variação dos cenários", unit: "p.p.", hint: "De 0 a 20. Pessimista e otimista: retorno menos e mais isso." },
];

export function ProjectionSettingsDialog({
  open,
  onOpenChange,
  settings,
  invalid,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ProjectionSettings;
  invalid: ReadonlySet<string>;
  onChange: (field: keyof ProjectionSettings, value: string) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="projection-settings">
          <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Ajustes</Dialog.Title>
              <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">As premissas da projeção.</Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Fechar"
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <XIcon aria-hidden="true" size={15} weight="bold" />
            </Dialog.Close>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
            {FIELDS.map((field) => (
              <div key={field.key}>
                <label className="block">
                  <span className="mb-1.5 block text-[length:var(--fs-11)] font-medium text-muted-foreground">{field.label}</span>
                  <span className="relative block">
                    <input
                      value={settings[field.key]}
                      inputMode="decimal"
                      autoComplete="off"
                      aria-invalid={invalid.has(field.key) || undefined}
                      data-testid={`projection-field-${field.key}`}
                      onChange={(event) => onChange(field.key, event.target.value)}
                      className={cn(inputClass, "pr-12 font-mono tabular-nums", invalid.has(field.key) && "border-destructive")}
                    />
                    <span className={cn("pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center", adornmentClass)}>
                      {field.unit}
                    </span>
                  </span>
                </label>
                <span className={cn("mt-1 block text-[length:var(--fs-11)]", invalid.has(field.key) ? "text-destructive" : "text-muted-foreground/80")}>
                  {field.hint}
                </span>
              </div>
            ))}
          </div>

          <footer className="flex shrink-0 justify-end border-t border-border/70 px-5 py-3 sm:px-6">
            <Dialog.Close data-testid="projection-settings-done" className={primaryButtonClass}>
              Concluir
            </Dialog.Close>
          </footer>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
