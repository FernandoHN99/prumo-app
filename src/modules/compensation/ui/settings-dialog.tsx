"use client";

import { Dialog } from "@base-ui/react/dialog";
import { XIcon } from "@phosphor-icons/react/dist/ssr";

import { Segmented } from "@/components/product/segmented";
import { AmountField, Field, NumberField, type FormApi } from "@/modules/compensation/ui/fields";
import { backdropClass, primaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";

// Os ajustes da calculadora CLT × PJ (spec 114), num modal sobre a tela: o botão "Ajustes" do topo o abre
// e o painel de "Salário e benefícios" não muda. Uma aba para a CLT e outra para o PJ, e o que vale para
// os dois lados (prazo curto) à parte, embaixo.

export type SettingsTab = "clt" | "pj";

const SETTINGS_TABS = [
  { value: "clt", label: "Ajustes CLT", testId: "settings-clt" },
  { value: "pj", label: "Ajustes PJ", testId: "settings-pj" },
] as const;

const popupClass =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[min(480px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none transition-[scale,opacity] duration-150 ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";

export function SettingsDialog({
  open,
  onOpenChange,
  api,
  tab,
  onTab,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: FormApi;
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={popupClass} data-testid="settings-dialog">
          <header className="flex items-start gap-4 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">Ajustes</Dialog.Title>
              <Dialog.Description className="mt-1 text-xs leading-5 text-muted-foreground">
                As premissas da conta, para a CLT e para o PJ.
              </Dialog.Description>
            </div>
            <Dialog.Close
              aria-label="Fechar"
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <XIcon aria-hidden="true" size={15} weight="bold" />
            </Dialog.Close>
          </header>

          <div data-testid="settings-body" className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
            <Segmented kind="tabs" stretch label="Ajustes" options={SETTINGS_TABS} value={tab} onChange={onTab} />
            <div role="tabpanel" aria-label={SETTINGS_TABS.find((item) => item.value === tab)?.label} className="space-y-4">
              {tab === "clt" ? <CltSettings api={api} /> : <PjSettings api={api} />}
            </div>
            <div className="space-y-4 border-t border-border/60 pt-4">
              <p className="text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Em comum</p>
              <NumberField
                api={api}
                field="shortMonths"
                label="Prazo curto"
                unit="meses"
                hint="De 1 a 11 meses; é o primeiro cartão do resultado."
              />
            </div>
          </div>

          <footer className="flex shrink-0 justify-end border-t border-border/70 px-5 py-3 sm:px-6">
            <Dialog.Close data-testid="settings-done" className={primaryButtonClass}>
              Concluir
            </Dialog.Close>
          </footer>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CltSettings({ api }: { api: FormApi }) {
  const { form } = api;

  return (
    <>
      <NumberField api={api} field="dependents" label="Dependentes no imposto de renda" unit="pessoas" />
      <Field label="Saque-aniversário do FGTS" hint="Sem ele, o FGTS só sai na dispensa e não conta em “Só o que recebo”.">
        <Segmented
          label="Saque-aniversário do FGTS"
          options={[
            { value: "yes", label: "Sim" },
            { value: "no", label: "Não" },
          ]}
          value={form.fgtsBirthday}
          onChange={(value) => api.set("fgtsBirthday", value)}
        />
      </Field>
      <NumberField
        api={api}
        field="fgtsReturn"
        label="Rendimento anual do FGTS"
        unit="% ao ano"
        decimal
        hint="Estimativa: 3% mais TR e distribuição de lucro."
      />
    </>
  );
}

function PjSettings({ api }: { api: FormApi }) {
  const { form } = api;

  return (
    <>
      <Field label="Regime do PJ">
        <Segmented
          label="Regime do PJ"
          options={[
            { value: "simples", label: "Simples Nacional" },
            { value: "flat", label: "Alíquota livre" },
          ]}
          value={form.regime}
          onChange={(value) => api.set("regime", value)}
        />
      </Field>
      {form.regime === "flat" ? (
        <NumberField
          api={api}
          field="flatRate"
          label="Alíquota sobre a nota"
          unit="%"
          decimal
          hint="Para MEI ou Lucro Presumido, use a alíquota efetiva que o contador informa."
        />
      ) : null}
      <Field label="Pró-labore">
        <Segmented
          label="Pró-labore"
          options={[
            { value: "auto", label: "Automático" },
            { value: "fixed", label: "Informado" },
          ]}
          value={form.proLabore}
          onChange={(value) => api.set("proLabore", value)}
        />
      </Field>
      {form.proLabore === "fixed" ? <AmountField api={api} field="proLaboreAmount" label="Pró-labore por mês" /> : null}
      <p className="text-[length:var(--fs-11)] text-muted-foreground/80">
        {form.regime === "simples"
          ? "Automático: 28% da nota, o mínimo para ficar no Anexo III do Simples."
          : "Automático: um salário mínimo."}
      </p>
      <AmountField api={api} field="fixedCosts" label="Contador e custos fixos do PJ por mês" />
      <NumberField
        api={api}
        field="daysOff"
        label="Dias de férias que você tira por ano"
        unit="dias"
        hint="No PJ, os dias que o contratante não paga ficam sem nota."
      />
    </>
  );
}
