"use client";

import { CaretUpIcon } from "@phosphor-icons/react/dist/ssr";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { BottomSheet, BottomSheetTrigger } from "@/components/product/bottom-sheet";
import { AdjustmentsButton } from "@/components/product/adjustments-button";
import { Segmented } from "@/components/product/segmented";
import type { Mode } from "@/modules/compensation/domain/comparison";
import type { FormApi } from "@/modules/compensation/ui/fields";
import {
  computeHorizons,
  DEFAULT_FORM,
  parseForm,
  sanitizeDraft,
  type FieldName,
  type FormState,
  type Origin,
} from "@/modules/compensation/application/form-model";
import { ProposalForm } from "@/modules/compensation/ui/proposal-form";
import { SettingsDialog, type SettingsTab } from "@/modules/compensation/ui/settings-dialog";
import { reais, ResultPanel } from "@/modules/compensation/ui/result-panel";

// Calculadora CLT × PJ (spec 114): o usuário preenche um lado e vê o equivalente do outro em três
// prazos. Tudo é conta no navegador; os campos ficam num rascunho local (`localStorage`) até a
// spec 114 trazer as comparações salvas.

const DRAFT_KEY = "clt-pj-draft";
const ORIGINS = [
  { value: "clt", label: "Proposta CLT", testId: "origin-clt" },
  { value: "pj", label: "Proposta PJ", testId: "origin-pj" },
] as const;

type Draft = { form: FormState; mode: Mode };

function readDraft(): Draft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);

    if (!raw) {
      return null;
    }

    const saved = JSON.parse(raw) as { form?: unknown; mode?: unknown };

    return { form: sanitizeDraft(saved.form), mode: saved.mode === "pocket" ? "pocket" : "rights" };
  } catch {
    return null;
  }
}

function writeDraft(draft: Draft) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Sem armazenamento (janela privada, site bloqueado): a tela funciona do mesmo jeito.
  }
}

const subscribeNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;

export function CompensationView({ menu }: { menu?: ReactNode }) {
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [mode, setMode] = useState<Mode>("rights");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("clt");
  const [selected, setSelected] = useState(1);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  // Marca a página hidratada para os testes de interface.
  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer);

  // O rascunho entra depois da hidratação, para o servidor e o navegador começarem iguais.
  useEffect(() => {
    const draft = readDraft();

    if (draft) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- ler o armazenamento do navegador só cabe depois de montar
      setForm(draft.form);
      setMode(draft.mode);
    }

    setRestored(true);
  }, []);

  useEffect(() => {
    if (restored) {
      writeDraft({ form, mode });
    }
  }, [form, mode, restored]);

  const parsed = useMemo(() => parseForm(form), [form]);
  const horizons = useMemo(() => (parsed.kind === "ready" ? computeHorizons(parsed.inputs, mode) : []), [parsed, mode]);
  const invalid = useMemo(() => new Set<FieldName>(parsed.kind === "invalid" ? parsed.fields : []), [parsed]);

  const api: FormApi = {
    form,
    invalid,
    set: (field, value) => setForm((previous) => ({ ...previous, [field]: value })),
  };

  const origin: Origin = form.origin;
  const current = horizons[selected] ?? horizons[1];
  const panel = (
    <ResultPanel
      parsed={parsed}
      origin={origin}
      horizons={horizons}
      selected={selected}
      onSelect={setSelected}
      mode={mode}
      onMode={setMode}
    />
  );

  return (
    <div
      data-testid="clt-pj-view"
      data-hydrated={hydrated || undefined}
      className="relative mx-auto w-full max-w-[1472px] px-5 py-8 pb-28 sm:px-7 sm:py-10 sm:pb-28 lg:pb-10 xl:px-12 xl:py-12"
    >
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />

      <header className="border-b border-border/70 pb-8">
        <div className="flex items-center gap-3">
          {menu}
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">Ferramentas</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">CLT × PJ</h1>
      </header>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Partir de</span>
          <Segmented
            label="Partir de"
            options={ORIGINS}
            value={origin}
            onChange={(value) => api.set("origin", value)}
            testId="origin-switch"
          />
        </div>
        <AdjustmentsButton onClick={() => setSettingsOpen(true)} testId="view-settings" expanded={settingsOpen} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:items-start">
        <section aria-label="Proposta" className="premium-panel rounded-[24px] p-5 sm:p-7">
          <ProposalForm api={api} />
        </section>
        <section
          aria-label="Resultado"
          className="premium-panel hidden rounded-[24px] p-5 sm:p-7 lg:sticky lg:top-6 lg:block"
        >
          {panel}
        </section>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        api={api}
        tab={settingsTab}
        onTab={setSettingsTab}
      />

      <div
        data-testid="result-bar"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur lg:hidden"
      >
        <BottomSheet
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          title="Equivalente"
          testId="result-sheet"
          trigger={
            <BottomSheetTrigger
              data-testid="result-bar-trigger"
              className="flex min-h-11 w-full items-center justify-between gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span className="min-w-0">
                <span className="block text-[length:var(--fs-10)] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  {current ? `Equivalente em ${current.label.toLowerCase()}` : "Equivalente"}
                </span>
                <span data-testid="result-bar-value" className="block truncate font-mono text-lg font-medium tracking-[-0.04em]">
                  {current?.result.ok ? reais(current.result.equivalent) : current ? "Sem equivalente" : "Preencha a proposta"}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                Ver detalhes
                <CaretUpIcon aria-hidden="true" size={12} weight="bold" />
              </span>
            </BottomSheetTrigger>
          }
        >
          {panel}
        </BottomSheet>
      </div>
    </div>
  );
}
