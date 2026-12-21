"use client";

import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  RepeatIcon,
  UsersThreeIcon,
  XIcon,
} from "@phosphor-icons/react/dist/ssr";
import { parseAsArrayOf, parseAsBoolean, parseAsString, useQueryStates } from "nuqs";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useHotkeys } from "react-hotkeys-hook";

import { reopenFamilyEntryAction, settleFamilyEntriesAction, undoFamilyChangeAction, type FamilyActionResult } from "@/app/actions/family-expenses";
import { KpiCard } from "@/components/product/kpi-card";
import { filterBadge } from "@/components/product/page-controls";
import { YearMonthPicker } from "@/components/product/year-month-picker";
import { field } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { ImportBackupLink } from "@/modules/backup/ui/import-backup-link";
import type { FamilyLedger } from "@/modules/family-expenses/application/get-family-ledger";
import { formatCompetenceLong, isCompetence } from "@/lib/competence";
import {
  DIRECTION_LABELS,
  DIRECTION_MEANINGS,
  displayDescription,
  signedCents,
  STATUS_LABELS,
  summarizeEntries,
  type Direction,
  type EntryStatus,
  type LedgerEntry,
  type LedgerFilters,
  type LedgerSeries,
} from "@/modules/family-expenses/domain/ledger";
import { fullYearCompetences, pendingFilterActivity, resolveFamilyWorkspaceFilters, selectCompetence } from "@/modules/family-expenses/domain/filters";
import { formatCents, type Cents } from "@/lib/money";
import { EntryDialog, type EntryDialogTarget } from "@/modules/family-expenses/ui/entry-dialog";
import { balanceMeaning, DirectionBadge, SignedAmount, StatusBadge } from "@/modules/family-expenses/ui/ledger-parts";
import { SettleDialog, type SettleTarget } from "@/modules/family-expenses/ui/settle-dialog";
import { headerPrimaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";
import { EditToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";
import { MultiSelectFilter } from "@/modules/portfolio/ui/multi-select-filter";
import { PositionsFilterSheet, type FilterGroup } from "@/modules/portfolio/ui/positions-filter-sheet";

// Gastos familiares: mês atual por padrão, seleção única de pessoa e meses
// únicos ou múltiplos (spec 086). A URL governa os badges, filtros e totais.

const list = parseAsArrayOf(parseAsString).withDefault([]);

const STATUS_PARAMS: Record<string, EntryStatus> = { pendente: "PENDING", acertado: "SETTLED" };
const DIRECTION_PARAMS: Record<string, Direction> = { deve: "RECEIVABLE", devo: "PAYABLE" };

type EntryDialogState = { open: boolean; target: EntryDialogTarget | null; key: number };

export function FamilyLedgerWorkspace({ ledger, menu }: { ledger: FamilyLedger; menu?: ReactNode }) {
  const [query, setQuery] = useQueryStates(
    { competencia: list, pessoa: list, status: list, tipo: list, q: parseAsString.withDefault(""), multimes: parseAsBoolean.withDefault(false) },
    { clearOnDefault: true },
  );
  const [entryDialog, setEntryDialog] = useState<EntryDialogState>({ open: false, target: null, key: 0 });
  const [settle, setSettle] = useState<{ open: boolean; target: SettleTarget | null }>({ open: false, target: null });
  const [toast, setToast] = useState<EditToastState | null>(null);
  const [isUndoing, startUndo] = useTransition();
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [, startSettling] = useTransition();
  const sequence = useRef(0);
  // Marca a página hidratada para os testes de interface (como a faixa de competências).
  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer);

  const contacts = useMemo(() => new Map(ledger.contacts.map((contact) => [contact.id, contact.name])), [ledger.contacts]);
  const series = useMemo(() => new Map(ledger.series.map((entry) => [entry.id, entry])), [ledger.series]);
  const resolved = useMemo(
    () => resolveFamilyWorkspaceFilters(ledger.entries, filtersFromQuery(query), { contacts, series }, ledger.currentCompetence),
    [ledger.entries, ledger.currentCompetence, query, contacts, series],
  );
  const { filters, entries: filtered } = resolved;
  // O mês vem antes da pessoa (spec 091): as opções cobrem os anos com
  // lançamentos de qualquer pessoa, além do atual e dos já escolhidos.
  const competences = useMemo(
    () => fullYearCompetences([ledger.currentCompetence, ...filters.competences, ...ledger.entries.map((entry) => entry.competence)]),
    [ledger.entries, ledger.currentCompetence, filters.competences],
  );
  const activity = pendingFilterActivity(ledger.entries, filters);
  const multipleMonths = query.multimes || filters.competences.length > 1;

  // Mantém URL e opções em acordo, inclusive ao voltar no histórico ou quando
  // um acerto muda os status disponíveis. Nunca fica seleção invisível ativa.
  useEffect(() => {
    const next = queryFromFilters(filters);
    if (
      query.competencia.join(",") !== next.competencia.join(",") ||
      query.pessoa.join(",") !== next.pessoa.join(",") ||
      query.status.join(",") !== next.status.join(",") ||
      query.tipo.join(",") !== next.tipo.join(",")
    ) {
      void setQuery(next);
    }
  }, [filters, query, setQuery]);

  const updateFilters = (patch: Partial<LedgerFilters>) => {
    const next = resolveFamilyWorkspaceFilters(ledger.entries, { ...filters, ...patch }, { contacts, series }, ledger.currentCompetence);
    void setQuery(queryFromFilters(next.filters));
  };
  const summary = summarizeEntries(filtered, contacts);
  const visiblePending = filtered.filter((entry) => entry.status === "PENDING");
  const groups = groupByCompetence(filtered);
  const defaultFilters = resolveFamilyWorkspaceFilters(ledger.entries, filtersFromQuery({
    competencia: [], pessoa: [], status: [], tipo: [], q: "",
  }), { contacts, series }, ledger.currentCompetence).filters;
  const filtering = JSON.stringify(queryFromFilters(filters)) !== JSON.stringify(queryFromFilters(defaultFilters)) || multipleMonths;

  const notify = useCallback((result: FamilyActionResult) => {
    setToast({
      id: ++sequence.current,
      tone: result.ok ? "success" : "error",
      message: result.message,
      undoToken: result.ok ? result.undoToken : undefined,
    });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  const undo = (token: string) =>
    startUndo(async () => {
      notify(await undoFamilyChangeAction(token));
    });

  const openCreate = () =>
    setEntryDialog((current) => ({
      open: true,
      key: current.key + 1,
      target: {
        mode: "create",
        competence: filters.competences.length === 1 ? filters.competences[0] : ledger.currentCompetence,
        contactId: filters.contacts.length === 1 ? filters.contacts[0] : null,
      },
    }));

  const openEdit = (entry: LedgerEntry) =>
    setEntryDialog((current) => ({
      open: true,
      key: current.key + 1,
      target: { mode: "edit", entry, series: entry.seriesId ? (series.get(entry.seriesId) ?? null) : null },
    }));

  useHotkeys(
    "n",
    (event) => {
      event.preventDefault();
      openCreate();
    },
    // Só com a página livre: nunca por cima de um formulário ou confirmação aberta.
    { enabled: !entryDialog.open && !settle.open },
  );

  const settleOne = (entry: LedgerEntry) => {
    setSettlingId(entry.id);
    startSettling(async () => {
      notify(await settleFamilyEntriesAction({ ids: [entry.id] }));
      setSettlingId(null);
    });
  };

  const reopenOne = (entry: LedgerEntry) => {
    setSettlingId(entry.id);
    startSettling(async () => {
      notify(await reopenFamilyEntryAction({ id: entry.id }));
      setSettlingId(null);
    });
  };

  const askSettle = (title: string, entries: LedgerEntry[]) => {
    if (entries.length > 0) setSettle({ open: true, target: { title, entries } });
  };

  const chooseMonth = (value: string) =>
    updateFilters({ competences: selectCompetence(filters.competences, value, multipleMonths, ledger.currentCompetence) });

  // "Ano todo": marca os doze meses do ano aberto, ou os desmarca quando já estão
  // todos marcados. Passa ao modo de vários meses; sem nenhum mês, volta ao atual.
  const toggleYear = (year: number) => {
    const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`);
    const rest = filters.competences.filter((month) => !months.includes(month));
    const whole = months.every((month) => filters.competences.includes(month));
    const next = whole ? rest : [...rest, ...months];
    const resolvedNext = resolveFamilyWorkspaceFilters(
      ledger.entries,
      { ...filters, competences: next.length > 0 ? next : [ledger.currentCompetence] },
      { contacts, series },
      ledger.currentCompetence,
    );
    void setQuery({ ...queryFromFilters(resolvedNext.filters), multimes: true });
  };

  const toggleMultipleMonths = () => {
    const next = resolveFamilyWorkspaceFilters(ledger.entries, {
      ...filters,
      competences: multipleMonths ? filters.competences.slice(-1) : filters.competences,
    }, { contacts, series }, ledger.currentCompetence);
    void setQuery({ ...queryFromFilters(next.filters), multimes: !multipleMonths });
  };

  const clearFilters = () => void setQuery({ ...queryFromFilters(defaultFilters), multimes: false });

  const filterGroups: FilterGroup[] = [
    {
      key: "pessoa",
      label: "Pessoa",
      options: resolved.contactIds,
      selected: filters.contacts,
      onChange: (next) => updateFilters({ contacts: next.slice(-1) }),
      multiple: false,
      subtle: true,
      formatOption: (id) => contacts.get(id) ?? id,
    },
    {
      key: "status",
      subtle: true,
      label: "Status",
      options: Object.keys(STATUS_PARAMS).filter((value) => resolved.statuses.includes(STATUS_PARAMS[value])),
      selected: Object.keys(STATUS_PARAMS).filter((value) => filters.statuses.includes(STATUS_PARAMS[value])),
      onChange: (next) => updateFilters({ statuses: next.map((value) => STATUS_PARAMS[value]) }),
      formatOption: (value) => STATUS_LABELS[STATUS_PARAMS[value]],
    },
    {
      key: "tipo",
      subtle: true,
      label: "Tipo",
      options: Object.keys(DIRECTION_PARAMS).filter((value) => resolved.directions.includes(DIRECTION_PARAMS[value])),
      selected: Object.keys(DIRECTION_PARAMS).filter((value) => filters.directions.includes(DIRECTION_PARAMS[value])),
      onChange: (next) => updateFilters({ directions: next.map((value) => DIRECTION_PARAMS[value]) }),
      formatOption: (value) => `${DIRECTION_LABELS[DIRECTION_PARAMS[value]]} · ${DIRECTION_MEANINGS[DIRECTION_PARAMS[value]]}`,
    },
  ];

  const dialogs = (
    <>
      <EntryDialog
        open={entryDialog.open}
        onOpenChange={(open) => setEntryDialog((current) => ({ ...current, open }))}
        target={entryDialog.target}
        formKey={entryDialog.key}
        contacts={ledger.contacts}
        onSaved={notify}
      />
      <SettleDialog
        open={settle.open}
        onOpenChange={(open) => setSettle((current) => ({ ...current, open }))}
        target={settle.target}
        contacts={contacts}
        series={series}
        onSettled={notify}
      />
      <EditToast toast={toast} onDismiss={dismissToast} onUndo={undo} undoing={isUndoing} />
    </>
  );

  const actions = (
    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
      <button type="button" onClick={openCreate} className={headerPrimaryButtonClass} aria-keyshortcuts="n">
        <PlusIcon aria-hidden="true" size={14} weight="bold" />
        Novo lançamento
      </button>
    </div>
  );

  if (ledger.entries.length === 0) {
    return (
      <div
        data-testid="family-ledger"
        data-hydrated={hydrated || undefined}
        className="relative mx-auto w-full max-w-[1472px] px-5 py-8 sm:px-7 sm:py-10 xl:px-12 xl:py-12"
      >
        {menu}
        <div className="flex min-h-[55dvh] flex-col items-center justify-center text-center">
          <span className="grid size-12 place-items-center rounded-2xl border border-border bg-card text-primary">
            <UsersThreeIcon aria-hidden="true" size={22} weight="duotone" />
          </span>
          <h1 className="mt-6 text-2xl font-semibold tracking-[-0.04em]">Nenhum lançamento ainda</h1>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {actions}
            <ImportBackupLink />
          </div>
        </div>
        {dialogs}
      </div>
    );
  }

  const peopleWithReceivable = summary.people.filter((person) => person.pendingCents > 0).length;
  const peopleWithPayable = summary.people.filter((person) => person.pendingCents < 0).length;

  return (
    <div
      data-testid="family-ledger"
      data-hydrated={hydrated || undefined}
      className="relative mx-auto w-full max-w-[1472px] px-5 py-8 sm:px-7 sm:py-10 xl:px-12 xl:py-12"
    >
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />

      <header className="flex flex-col gap-6 border-b border-border/70 pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {/* O hambúrguer fica junto do título, sem faixa própria (spec 087). */}
          <div className="flex items-center gap-3">
            {menu}
            <p className="text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase">Renda</p>
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] sm:text-[2.65rem]">Gastos familiares</h1>
          <p className="mt-3 text-sm text-muted-foreground" data-testid="family-count">
            {ledger.entries.length} lançamentos · {ledger.contacts.length} pessoas
          </p>
        </div>
        {actions}
      </header>

      <div className="mt-6">
        <YearMonthPicker
          months={competences}
          selected={filters.competences}
          multiple={multipleMonths}
          pendingMonths={activity.months}
          resultLabel={`Ver ${filtered.length} ${filtered.length === 1 ? "lançamento" : "lançamentos"}`}
          onSelect={chooseMonth}
          onToggleYear={toggleYear}
          onToggleMultiple={toggleMultipleMonths}
        />
      </div>

      <section aria-label="Resumo" className="mt-6 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
        <BalanceCard
          label="Saldo pendente"
          cents={summary.totals.pendingCents}
          detail={`${balanceMeaning(summary.totals.pendingCents)} · ${summary.totals.pendingCount} ${summary.totals.pendingCount === 1 ? "pendente" : "pendentes"}`}
          testId="family-kpi-pending"
          emphasis
        />
        <BalanceCard
          label="A receber"
          cents={summary.totals.receivableCents}
          detail={`de ${peopleWithReceivable} ${peopleWithReceivable === 1 ? "pessoa" : "pessoas"}`}
          testId="family-kpi-receivable"
          tone="up"
        />
        <BalanceCard
          label="A pagar"
          cents={summary.totals.payableCents}
          detail={`a ${peopleWithPayable} ${peopleWithPayable === 1 ? "pessoa" : "pessoas"}`}
          testId="family-kpi-payable"
          tone="down"
        />
        <BalanceCard
          label="Acertado"
          cents={summary.totals.settledCents}
          detail={`${summary.totals.count - summary.totals.pendingCount} ${summary.totals.count - summary.totals.pendingCount === 1 ? "lançamento" : "lançamentos"}`}
          testId="family-kpi-settled"
        />
      </section>

      <section aria-label="Filtros" className="mt-6 space-y-4">
        {resolved.contactIds.length > 0 ? (
          <fieldset className="min-w-0" data-testid="family-person-badges">
            <legend className="mb-2 text-[length:var(--fs-10)] font-semibold tracking-[0.12em] text-muted-foreground uppercase">Pessoa</legend>
            <div className="flex flex-wrap gap-2">
              {resolved.contactIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filters.contacts.includes(id)}
                  title={activity.contacts.has(id) ? "Há lançamentos pendentes" : "Sem pendências nestes meses"}
                  data-no-pending={!activity.contacts.has(id)}
                  onClick={() => updateFilters({ contacts: [id] })}
                  className={filterBadge({ active: filters.contacts.includes(id), class: "max-w-full" })}
                >
                  <span className="truncate">{contacts.get(id)}</span>
                  {!activity.contacts.has(id) ? <CheckIcon aria-hidden="true" size={11} className="opacity-60" /> : null}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex h-10 min-w-0 flex-1 items-center sm:h-8 sm:min-w-[200px] sm:max-w-[280px] pointer-coarse:h-11">
            <span className="sr-only">Buscar lançamento</span>
            <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute left-3 text-muted-foreground sm:left-2.5" size={14} />
            <input
              type="search"
              value={query.q}
              onChange={(event) => updateFilters({ search: event.target.value })}
              placeholder="Descrição ou pessoa"
              className={field({ size: "search" })}
            />
          </label>

          <PositionsFilterSheet
            className="sm:hidden"
            testId="family-filter-sheet"
            groups={filterGroups}
            resultCount={filtered.length}
            resultLabel={(total) => `Ver ${total} ${total === 1 ? "lançamento" : "lançamentos"}`}
            onClear={clearFilters}
          />

          <div className="hidden sm:contents">
            {filterGroups.map((group) => (
              <MultiSelectFilter
                key={group.key}
                label={group.label}
                options={group.options}
                selected={group.selected}
                onChange={group.onChange}
                formatOption={group.formatOption}
                multiple={group.multiple}
              />
            ))}
            {filtering ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[length:var(--fs-11)] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <XIcon aria-hidden="true" size={12} weight="bold" />
                Limpar filtros
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <section className="premium-panel mt-5 overflow-hidden rounded-[24px]" aria-labelledby="family-entries-title">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-2.5 sm:px-6">
          <div className="flex items-baseline gap-2">
            <h2 id="family-entries-title" className="text-sm font-semibold tracking-[-0.025em]">
              Lançamentos
            </h2>
            <p className="text-[length:var(--fs-11)] text-muted-foreground" data-testid="family-filtered-count">
              {filtered.length} de {ledger.entries.length}
            </p>
          </div>
          {visiblePending.length > 0 ? (
            <button
              type="button"
              onClick={() => askSettle("Acertar pendentes dos filtros", visiblePending)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[length:var(--fs-11)] font-semibold text-foreground outline-none transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <CheckIcon aria-hidden="true" size={12} weight="bold" />
              Acertar pendentes
            </button>
          ) : null}
        </div>
        {filtered.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">
            Nenhum lançamento corresponde aos filtros.
          </p>
        ) : (
          groups.map((group) => {
            const groupPending = group.entries.filter((entry) => entry.status === "PENDING");
            const pendingCents = groupPending.reduce((sum, entry) => sum + signedCents(entry), 0);

            return (
              <section key={group.competence} aria-labelledby={`family-month-${group.competence}`} className={cn(groups.length > 1 && "mx-3 mb-3 overflow-hidden rounded-xl border border-border/70 sm:mx-4")}>
                <div
                  className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 px-5 py-2 sm:px-6", groups.length > 1 ? "bg-primary/[0.045]" : "border-t bg-white/[0.022]")}
                  data-testid="family-month-row"
                  data-competence={group.competence}
                >
                  <h3 id={`family-month-${group.competence}`} className="text-xs font-semibold text-foreground">
                    {formatCompetenceLong(group.competence)}
                  </h3>
                  <span className="text-[length:var(--fs-10)] text-muted-foreground">
                    {group.entries.length} {group.entries.length === 1 ? "lançamento" : "lançamentos"}
                  </span>
                  <span className="ml-auto inline-flex items-baseline gap-2 text-[length:var(--fs-11)]">
                    {groupPending.length > 0 ? (
                      <>
                        <span className="text-muted-foreground">Pendente</span>
                        <SignedAmount cents={pendingCents} />
                      </>
                    ) : (
                      <span className="text-muted-foreground">Tudo acertado</span>
                    )}
                  </span>
                </div>
                <ul role="list" className="divide-y divide-border/40">
                  {group.entries.map((entry) => (
                    <EntryRow
                      key={entry.id}
                      entry={entry}
                      series={entry.seriesId ? series.get(entry.seriesId) : undefined}
                      contactName={contacts.get(entry.contactId) ?? "—"}
                      settling={settlingId !== null}
                      onOpen={() => openEdit(entry)}
                      onSettle={() => settleOne(entry)}
                      onReopen={() => reopenOne(entry)}
                    />
                  ))}
                </ul>
              </section>
            );
          })
        )}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border-t border-border/70 px-5 py-2.5 text-xs sm:px-6" data-testid="family-footer">
          <span className="text-muted-foreground">
            {filtered.length} de {ledger.entries.length} lançamentos
          </span>
          <FooterValue label="Pendente" cents={summary.totals.pendingCents} />
          <FooterValue label="Acertado" cents={summary.totals.settledCents} />
          <FooterValue label="Total" cents={summary.totals.totalCents} emphasis />
        </div>
      </section>

      {dialogs}
    </div>
  );
}

function filtersFromQuery(query: { competencia: string[]; pessoa: string[]; status: string[]; tipo: string[]; q: string }): LedgerFilters {
  return {
    competences: query.competencia.filter(isCompetence),
    contacts: query.pessoa,
    statuses: query.status.map((value) => STATUS_PARAMS[value]).filter(Boolean),
    directions: query.tipo.map((value) => DIRECTION_PARAMS[value]).filter(Boolean),
    search: query.q,
  };
}

function queryFromFilters(filters: LedgerFilters) {
  return {
    competencia: filters.competences,
    pessoa: filters.contacts,
    status: Object.keys(STATUS_PARAMS).filter((value) => filters.statuses.includes(STATUS_PARAMS[value])),
    tipo: Object.keys(DIRECTION_PARAMS).filter((value) => filters.directions.includes(DIRECTION_PARAMS[value])),
    q: filters.search,
  };
}

const subscribeNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;

function EntryRow({
  entry,
  series,
  contactName,
  settling,
  onOpen,
  onSettle,
  onReopen,
}: {
  entry: LedgerEntry;
  series: LedgerSeries | undefined;
  contactName: string;
  settling: boolean;
  onOpen: () => void;
  onSettle: () => void;
  onReopen: () => void;
}) {
  const description = displayDescription(entry, series);
  const pending = entry.status === "PENDING";

  // A linha inteira abre a edição; a descrição é o botão real, para o teclado.
  const openFromRow = (event: MouseEvent<HTMLLIElement>) => {
    if ((event.target as HTMLElement).closest("button, a")) return;
    if (window.getSelection()?.toString()) return;
    onOpen();
  };

  return (
    <li
      role="listitem"
      data-testid="family-entry-row"
      data-status={entry.status}
      onClick={openFromRow}
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-5 py-2.5 transition-colors hover:bg-white/[0.018] sm:grid-cols-[minmax(0,1fr)_minmax(8rem,0.6fr)_auto] sm:gap-4 sm:px-6 sm:py-2"
    >
      <div className="min-w-0">
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "rounded-sm text-left text-[length:var(--fs-13)] font-medium [overflow-wrap:anywhere] underline-offset-4 outline-none transition-colors hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm",
            pending ? "text-foreground/90 hover:text-foreground" : "text-foreground/65",
          )}
        >
          {description}
        </button>
        {series ? (
          <span
            title={series.kind === "MONTHLY" ? "Mensal" : "Parcelado"}
            className="ml-1.5 inline-flex translate-y-0.5 text-muted-foreground/70"
          >
            <RepeatIcon aria-hidden="true" size={12} weight="bold" />
            <span className="sr-only">{series.kind === "MONTHLY" ? "mensal" : "parcelado"}</span>
          </span>
        ) : null}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--fs-11)] text-muted-foreground">
          <span className="[overflow-wrap:anywhere]">{contactName}</span>
          <DirectionBadge direction={entry.direction} />
        </p>
      </div>
      <div className="text-right text-xs font-medium sm:justify-self-start sm:text-sm">
        <span className="sr-only">Saldo: </span>
        <SignedAmount cents={signedCents(entry)} className={pending ? undefined : "opacity-70"} />
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="hidden sm:inline-flex">
          <StatusBadge status={entry.status} />
        </span>
        {pending ? (
          <button
            type="button"
            onClick={onSettle}
            disabled={settling}
            aria-label={`Acertar ${description}`}
            title="Acertar"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40 sm:size-7"
          >
            <CheckIcon aria-hidden="true" size={13} weight="bold" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onReopen}
            disabled={settling}
            aria-label={`Reverter acerto de ${description}`}
            title="Voltar a pendente"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40 sm:size-7"
          >
            <ArrowCounterClockwiseIcon aria-hidden="true" size={14} />
          </button>
        )}
      </div>
    </li>
  );
}

function BalanceCard({
  label,
  cents,
  detail,
  tone,
  emphasis = false,
  testId,
}: {
  label: string;
  cents: Cents;
  detail: string;
  /** Verde da marca para receber; atenção para pagar. */
  tone?: "up" | "down";
  emphasis?: boolean;
  testId?: string;
}) {
  // Zero fica neutro: nem a receber nem a pagar.
  const color =
    cents === 0
      ? "text-foreground"
      : tone === "up" || (!tone && cents > 0)
        ? "text-primary"
        : "text-warning-foreground";

  return (
    <KpiCard
      dense
      label={label}
      value={formatCents(cents, { signed: !tone })}
      valueClassName={color}
      valueData={{ "data-cents": cents }}
      detail={detail}
      emphasis={emphasis}
      testId={testId}
    />
  );
}

function FooterValue({ label, cents, emphasis = false }: { label: string; cents: Cents; emphasis?: boolean }): ReactNode {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-[length:var(--fs-10)] tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <span className={cn("font-mono text-sm", emphasis ? "text-primary" : "text-foreground")}>{formatCents(cents, { signed: true })}</span>
    </span>
  );
}

function groupByCompetence(entries: readonly LedgerEntry[]) {
  const groups: { competence: string; entries: LedgerEntry[] }[] = [];

  for (const entry of entries) {
    const last = groups.at(-1);
    if (last && last.competence === entry.competence) {
      last.entries.push(entry);
    } else {
      groups.push({ competence: entry.competence, entries: [entry] });
    }
  }

  return groups;
}
