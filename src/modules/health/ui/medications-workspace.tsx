"use client";

import dynamic from "next/dynamic";
import { ChartFallback } from "@/components/product/chart-fallback";

import { CalendarCheckIcon, ClockIcon, PillIcon, PlusIcon, SigmaIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";

import type { HealthActionResult } from "@/app/actions/health";
import { AdjustmentsButton } from "@/components/product/adjustments-button";
import { Badge } from "@/components/product/badge";
import { KpiCard } from "@/components/product/kpi-card";
import { filterBadge, headerButton } from "@/components/product/page-controls";
import { YearMonthPicker } from "@/components/product/year-month-picker";
import { formatCompetence, summarizeCompetences, type Competence } from "@/lib/competence";
import type { HealthView, HistoryDose, MedicationItem } from "@/modules/health/application/get-health-view";
import { formatDose } from "@/modules/health/domain/dose";
import { describeDifference, HISTORY_PAGE_SIZE } from "@/modules/health/domain/summary";
import { previousCompetence } from "@/modules/health/domain/time";
import { DoseDeleteDialog, DoseDialog, type DoseDeleteTarget, type DoseDialogTarget } from "@/modules/health/ui/dose-dialog";
import { DoseHistory } from "@/modules/health/ui/dose-history";
import { formatLastDose, pluralDoses } from "@/modules/health/ui/health-format";
import { MedicationDialog, type MedicationDialogTarget } from "@/modules/health/ui/medication-dialog";
import { EditToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";

const DoseChart = dynamic(() => import("@/modules/health/ui/dose-chart").then((m) => m.DoseChart), { loading: () => <ChartFallback height={280} /> });

// Tela de Remédios (spec 120): o remédio escolhido, o período (a URL governa os dois), os cards, o gráfico e o
// histórico. O servidor lê só o que o filtro pede; aqui a escolha vira endereço e a página é lida de novo.

type DialogState<T> = { open: boolean; target: T | null; key: number };

type UrlState = { remedio: string | null; meses: readonly Competence[]; multimes: boolean; limite: number };

export function MedicationsWorkspace({
  view,
  menu,
  multipleFromUrl,
  historyLimit,
}: {
  view: HealthView;
  menu?: ReactNode;
  /** `?multimes=1`: o seletor de meses está no modo de vários meses, mesmo com um só marcado. */
  multipleFromUrl: boolean;
  historyLimit: number;
}) {
  const router = useRouter();
  const [navigating, startNavigating] = useTransition();
  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer);
  const sequence = useRef(0);
  const [toast, setToast] = useState<EditToastState | null>(null);
  const [doseDialog, setDoseDialog] = useState<DialogState<DoseDialogTarget>>({ open: false, target: null, key: 0 });
  const [medicationDialog, setMedicationDialog] = useState<DialogState<MedicationDialogTarget>>({ open: false, target: null, key: 0 });
  const [deleteTarget, setDeleteTarget] = useState<DoseDeleteTarget | null>(null);
  const [showArchived, setShowArchived] = useState(view.selected === null);

  const { selected, summary, selection } = view;
  const currentMonth = view.today.slice(0, 7);
  const multipleMonths = multipleFromUrl || selection.length > 1;
  const active = view.medications.filter((medication) => !medication.archived);
  const archived = view.medications.filter((medication) => medication.archived);
  const chips = [
    ...active,
    ...archived.filter((medication) => showArchived || medication.id === selected?.id),
  ];

  const notify = useCallback((result: HealthActionResult) => {
    setToast({ id: ++sequence.current, tone: result.ok ? "success" : "error", message: result.message });
  }, []);

  const navigate = (patch: Partial<UrlState>) => {
    const next: UrlState = { remedio: selected?.id ?? null, meses: selection, multimes: multipleFromUrl, limite: historyLimit, ...patch };
    const params = new URLSearchParams();

    if (next.remedio) params.set("remedio", next.remedio);
    if (!(next.meses.length === 1 && next.meses[0] === currentMonth)) params.set("meses", next.meses.join(","));
    if (next.multimes) params.set("multimes", "1");
    if (next.limite > HISTORY_PAGE_SIZE) params.set("limite", String(next.limite));

    startNavigating(() => router.replace(params.size > 0 ? `/remedios?${params}` : "/remedios", { scroll: false }));
  };

  const chooseMedication = (medication: MedicationItem) => navigate({ remedio: medication.id, limite: HISTORY_PAGE_SIZE });

  const chooseMonth = (month: string) => {
    if (!multipleMonths) {
      navigate({ meses: [month], limite: HISTORY_PAGE_SIZE });
      return;
    }

    const next = selection.includes(month) ? selection.filter((entry) => entry !== month) : [...selection, month];
    navigate({ meses: next.length > 0 ? next : [currentMonth], multimes: true, limite: HISTORY_PAGE_SIZE });
  };

  // "Ano todo": marca os doze meses do ano aberto, ou os desmarca quando já estão todos marcados.
  const toggleYear = (year: number) => {
    const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
    const rest = selection.filter((month) => !months.includes(month));
    const whole = months.every((month) => selection.includes(month));
    const next = whole ? rest : [...rest, ...months];

    navigate({ meses: next.length > 0 ? next : [currentMonth], multimes: true, limite: HISTORY_PAGE_SIZE });
  };

  const toggleMultiple = () =>
    navigate({ meses: multipleMonths ? selection.slice(-1) : selection, multimes: !multipleMonths, limite: HISTORY_PAGE_SIZE });

  const openRegister = () => {
    if (selected) {
      setDoseDialog((current) => ({ open: true, target: { mode: "create", medication: selected }, key: current.key + 1 }));
    }
  };

  const openEdit = (dose: HistoryDose) => {
    if (selected) {
      setDoseDialog((current) => ({ open: true, target: { mode: "edit", medication: selected, dose }, key: current.key + 1 }));
    }
  };

  const openMedication = (target: MedicationDialogTarget) => setMedicationDialog((current) => ({ open: true, target, key: current.key + 1 }));

  const medicationSaved = (result: HealthActionResult) => {
    notify(result);

    if (result.ok && result.id) {
      navigate({ remedio: result.id, limite: HISTORY_PAGE_SIZE });
    }
  };

  const header = (
    <header className="flex flex-col gap-6 border-b border-border/70 pb-8 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex items-center gap-3">
          {menu}
          <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">Saúde</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">Remédios</h1>
        {selected ? (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground" data-testid="medication-summary">
            <span>
              {selected.name} · dose padrão {formatDose(selected.defaultDose, selected.unit)}
            </span>
            {selected.archived ? <Badge tone="neutral">Arquivado</Badge> : null}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {selected ? (
          <AdjustmentsButton onClick={() => openMedication({ mode: "edit", medication: selected })} testId="medication-settings" />
        ) : null}
        {selected ? (
          <button
            type="button"
            onClick={openRegister}
            disabled={selected.archived}
            className={headerButton({ variant: "primary" })}
            data-testid="register-dose"
          >
            <PlusIcon aria-hidden="true" size={14} weight="bold" />
            Registrar dose
          </button>
        ) : null}
      </div>
    </header>
  );

  const dialogs = (
    <>
      <DoseDialog
        open={doseDialog.open}
        onOpenChange={(open) => setDoseDialog((current) => ({ ...current, open }))}
        target={doseDialog.target}
        formKey={doseDialog.key}
        today={view.today}
        onSaved={notify}
      />
      <DoseDeleteDialog target={deleteTarget} onOpenChange={(open) => (open ? undefined : setDeleteTarget(null))} onDeleted={notify} />
      <MedicationDialog
        open={medicationDialog.open}
        onOpenChange={(open) => setMedicationDialog((current) => ({ ...current, open }))}
        target={medicationDialog.target}
        formKey={medicationDialog.key}
        onSaved={medicationSaved}
      />
      <EditToast toast={toast} onDismiss={() => setToast(null)} onUndo={() => undefined} undoing={false} />
    </>
  );

  const shell = (children: ReactNode) => (
    <div
      data-testid="medications-view"
      data-hydrated={hydrated || undefined}
      className="relative mx-auto w-full max-w-[1472px] px-5 py-8 pb-28 sm:px-7 sm:py-10 sm:pb-28 lg:pb-10 xl:px-12 xl:py-12"
    >
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />
      {children}
      {dialogs}
    </div>
  );

  if (!selected || !summary) {
    return shell(
      <>
        {header}
        {view.medications.length > 0 ? <MedicationChips chips={chips} selectedId={null} archivedCount={0} showArchived onChoose={chooseMedication} onToggleArchived={() => undefined} onNew={() => openMedication({ mode: "create" })} /> : null}
        <div className="flex min-h-[45dvh] flex-col items-center justify-center text-center" data-testid="medications-empty">
          <span className="grid size-12 place-items-center rounded-2xl border border-border bg-card text-primary">
            <PillIcon aria-hidden="true" size={22} weight="duotone" />
          </span>
          <h2 className="mt-6 text-2xl font-semibold tracking-[-0.04em]">
            {view.medications.length > 0 ? "Todos os remédios estão arquivados" : "Nenhum remédio cadastrado"}
          </h2>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            {view.medications.length > 0
              ? "Escolha um deles acima e reative-o em Ajustes, ou cadastre outro."
              : "Cadastre o remédio com a dose padrão e registre cada dose com um toque."}
          </p>
          <button type="button" onClick={() => openMedication({ mode: "create" })} data-testid="medication-new" className={`${headerButton({ variant: "primary" })} mt-6`}>
            <PlusIcon aria-hidden="true" size={14} weight="bold" />
            Cadastrar remédio
          </button>
        </div>
      </>,
    );
  }

  const previousMonth = selection.length === 1 ? previousCompetence(selection[0]) : null;

  return shell(
    <>
      {header}

      <div className="mt-6">
        <MedicationChips
          chips={chips}
          selectedId={selected.id}
          archivedCount={archived.length}
          showArchived={showArchived}
          onChoose={chooseMedication}
          onToggleArchived={() => setShowArchived((current) => !current)}
          onNew={() => openMedication({ mode: "create" })}
        />
      </div>

      <div className="mt-4">
        <YearMonthPicker
          months={view.months}
          selected={selection}
          multiple={multipleMonths}
          pendingMonths={EMPTY_MONTHS}
          resultLabel={`Ver ${pluralDoses(view.history.total)}`}
          onSelect={chooseMonth}
          onToggleYear={toggleYear}
          onToggleMultiple={toggleMultiple}
        />
      </div>

      <div className={navigating ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={navigating || undefined} data-testid="medications-content">
        <section aria-label="Resumo" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Doses"
            icon={<PillIcon aria-hidden="true" size={18} weight="duotone" />}
            value={summary.count}
            valueText={String(summary.count)}
            detail={
              view.previous && previousMonth
                ? `${describeDifference(summary.count, view.previous.count)} em relação a ${formatCompetence(previousMonth)}`
                : summarizeCompetences(selection)
            }
            testId="kpi-doses"
            dense
          />
          <KpiCard
            label="Total"
            icon={<SigmaIcon aria-hidden="true" size={18} weight="duotone" />}
            value={formatDose(summary.totalMilli, selected.unit)}
            valueText={formatDose(summary.totalMilli, selected.unit)}
            detail={summary.count > 0 ? `Média de ${formatDose(Math.round(summary.totalMilli / summary.count), selected.unit)} por dose` : "Nenhuma dose no período"}
            testId="kpi-total"
            dense
          />
          <KpiCard
            label="Dias com dose"
            icon={<CalendarCheckIcon aria-hidden="true" size={18} weight="duotone" />}
            value={summary.daysWithDose}
            valueText={String(summary.daysWithDose)}
            detail={`de ${summary.daysInPeriod} ${summary.daysInPeriod === 1 ? "dia" : "dias"} do período`}
            testId="kpi-days"
            dense
          />
          <KpiCard
            label="Última dose"
            icon={<ClockIcon aria-hidden="true" size={18} weight="duotone" />}
            value={formatLastDose(view.lastTakenAt, view.today)}
            valueText={formatLastDose(view.lastTakenAt, view.today)}
            detail={selected.name}
            testId="kpi-last"
            dense
          />
        </section>

        <section aria-label="Consumo no período" className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7">
          <h2 className="mb-4 text-base font-semibold tracking-[-0.025em]">
            Consumo {summary.granularity === "day" ? "por dia" : "por mês"}
          </h2>
          <DoseChart summary={summary} unit={selected.unit} />
        </section>

        <div className="mt-6">
          <DoseHistory
            history={view.history}
            medication={selected}
            busy={navigating}
            onEdit={openEdit}
            onDelete={(dose) => setDeleteTarget({ medication: selected, dose })}
            onMore={() => navigate({ limite: historyLimit + HISTORY_PAGE_SIZE })}
          />
        </div>
      </div>
    </>,
  );
}

function MedicationChips({
  chips,
  selectedId,
  archivedCount,
  showArchived,
  onChoose,
  onToggleArchived,
  onNew,
}: {
  chips: readonly MedicationItem[];
  selectedId: string | null;
  archivedCount: number;
  showArchived: boolean;
  onChoose: (medication: MedicationItem) => void;
  onToggleArchived: () => void;
  onNew: () => void;
}) {
  return (
    <div role="group" aria-label="Remédios" className="flex flex-wrap items-center gap-2" data-testid="medication-chips">
      {chips.map((medication) => (
        <button
          key={medication.id}
          type="button"
          aria-pressed={medication.id === selectedId}
          onClick={() => onChoose(medication)}
          data-testid="medication-chip"
          className={filterBadge({ active: medication.id === selectedId })}
        >
          {medication.name}
          {medication.archived ? <span className="text-[length:var(--fs-10)] opacity-70">arquivado</span> : null}
        </button>
      ))}
      {archivedCount > 0 ? (
        <button type="button" aria-pressed={showArchived} onClick={onToggleArchived} data-testid="medication-archived-toggle" className={filterBadge({ active: false, marked: showArchived })}>
          Arquivados ({archivedCount})
        </button>
      ) : null}
      <button type="button" onClick={onNew} data-testid="medication-new" className={filterBadge({ active: false })}>
        <PlusIcon aria-hidden="true" size={12} weight="bold" />
        Novo remédio
      </button>
    </div>
  );
}

const EMPTY_MONTHS: ReadonlySet<string> = new Set();
const subscribeNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;
