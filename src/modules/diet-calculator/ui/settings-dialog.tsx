"use client";

import { Dialog } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react/dist/ssr";

import { COEFFICIENT_LIMITS, type Coefficients } from "@/modules/diet-calculator/domain/parameters";
import { NumberField } from "@/modules/diet-calculator/ui/fields";
import type { CoefficientsForm } from "@/modules/diet-calculator/ui/form-model";
import { backdropClass, primaryButtonClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// Os ajustes da calculadora de dieta (spec 135): os coeficientes do NutrIA, editáveis, num modal aberto pelo
// botão "Ajustes" do topo. Valem no próximo "Calcular metas".

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(480px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

const sectionTitle = "text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase";

export function SettingsDialog({
  open,
  onOpenChange,
  coefficients,
  invalid,
  onChange,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  coefficients: CoefficientsForm;
  invalid: ReadonlySet<keyof Coefficients>;
  onChange: (key: keyof Coefficients, value: string) => void;
  onReset: () => void;
}) {
  const fieldOf = (key: keyof Coefficients, label: string, unit: string) => {
    const { min, max } = COEFFICIENT_LIMITS[key];
    return (
      <NumberField
        label={label}
        unit={unit}
        decimal
        value={coefficients[key]}
        onChange={(value) => onChange(key, value)}
        invalid={invalid.has(key)}
        hint={invalid.has(key) ? `De ${min} a ${max}.` : undefined}
        testId={`diet-setting-${key}`}
      />
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="diet-settings-dialog">
          <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Ajustes</Dialog.Title>
              <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">
                Os coeficientes da sugestão. Valem no próximo cálculo.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Fechar"
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <XIcon aria-hidden="true" size={15} weight="bold" />
            </Dialog.Close>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
            <section className="space-y-3">
              <p className={sectionTitle}>Proteína por kg de peso</p>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3">
                {fieldOf("proteinLoss", "Perder peso", "g/kg")}
                {fieldOf("proteinMaintain", "Manter", "g/kg")}
                {fieldOf("proteinGain", "Ganhar peso", "g/kg")}
              </div>
            </section>
            <section className="space-y-3 border-t border-border/60 pt-4">
              <p className={sectionTitle}>Gordura por kg de peso</p>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                {fieldOf("fatMale", "Masculino", "g/kg")}
                {fieldOf("fatFemale", "Feminino", "g/kg")}
              </div>
            </section>
            <section className="space-y-3 border-t border-border/60 pt-4">
              <p className={sectionTitle}>Meta pelo objetivo</p>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                {fieldOf("deficitPercent", "Déficit para perder", "%")}
                {fieldOf("surplusKcal", "Superávit para ganhar", "kcal")}
              </div>
            </section>
          </div>

          <footer className="flex shrink-0 justify-between gap-3 border-t border-border/70 px-5 py-3 sm:px-6">
            <button type="button" onClick={onReset} data-testid="diet-settings-reset" className={secondaryButtonClass}>
              Voltar ao padrão
            </button>
            <Dialog.Close data-testid="diet-settings-done" className={primaryButtonClass}>
              Concluir
            </Dialog.Close>
          </footer>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
