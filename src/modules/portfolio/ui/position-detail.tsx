"use client";

import dynamic from "next/dynamic";
import { ChartFallback } from "@/components/product/chart-fallback";

import { Dialog } from "@base-ui/react/dialog";
import NumberFlow from "@number-flow/react";
import {
  ArrowLeftIcon,
  ArrowsDownUpIcon,
  ChartPieSliceIcon,
  CoinsIcon,
  HandCoinsIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  TrashIcon,
  TrendDownIcon,
  TrendUpIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useCallback, useRef, useState, useTransition } from "react";

import {
  removePositionAction,
  removeTransactionAction,
  undoChangeAction,
  type EditActionResult,
} from "@/app/actions/edit-month";
import { KpiCard } from "@/components/product/kpi-card";
import { segmentedItem, segmentedRoot } from "@/components/product/segmented";
import { cn } from "@/lib/utils";
import type { EditingCatalog } from "@/modules/portfolio/application/get-editing-catalog";
import type { MonthPosition } from "@/modules/portfolio/application/get-month-positions";
import type { PositionHistoryView } from "@/modules/portfolio/application/get-position-history";
import type { HistorySlot, PositionSummary, PresentSlot } from "@/modules/portfolio/domain/position-history";
import { categoryColor } from "@/modules/portfolio/presentation/category-colors";
import {
  formatBrl,
  formatPriceBrl,
} from "@/modules/portfolio/presentation/portfolio-format";
import { allocationLabel, NO_STRATEGY } from "@/modules/portfolio/presentation/position-filters";
import {
  formatEstimatedPrice,
  formatPoints,
  formatQuantity,
  formatSignedBrl,
  formatUsd,
  monthLabel,
  monthRangeLabel,
  positionHref,
  positionsTableHref,
} from "@/modules/portfolio/presentation/position-page";
import { backdropClass, centeredPopupClass, secondaryButtonClass } from "@/modules/portfolio/ui/edit-dialogs";
import { EditToast, handOffToast, type EditToastState } from "@/modules/portfolio/ui/edit-toast";
import { ChangeKpiCard } from "@/modules/portfolio/ui/kpi-card";
import { MaturityBadge } from "@/modules/portfolio/ui/maturity-badge";
import { PositionAllocation } from "@/modules/portfolio/ui/position-allocation";
import { MonthHighlights } from "@/modules/portfolio/ui/position-highlights";
import { UsdBreakdown } from "@/modules/portfolio/ui/position-usd-breakdown";
import { isUsdTracked } from "@/modules/portfolio/domain/usd-performance";
import { PositionFormDialog, type PositionFormMonth } from "@/modules/portfolio/ui/position-form-dialog";
import { PositionMonthsTable } from "@/modules/portfolio/ui/position-months-table";
import {
  PositionTransactionDialog,
  transactionMonthOf,
  type TransactionEdit,
} from "@/modules/portfolio/ui/position-transaction-dialog";
import { PositionTransactions } from "@/modules/portfolio/ui/position-transactions";
import { CdiPanel } from "@/modules/portfolio/ui/cdi-panel";
import { ratesLabel } from "@/modules/portfolio/presentation/income-rate";
import { recordedByMonth } from "@/modules/portfolio/domain/position-transactions";
import { LiquidationDialog } from "@/modules/portfolio/ui/liquidation-dialog";

const PositionEvolutionChart = dynamic(() => import("@/modules/portfolio/ui/position-evolution-chart").then((m) => m.PositionEvolutionChart), { loading: () => <ChartFallback height={380} /> });
const AssetPriceChart = dynamic(() => import("@/modules/portfolio/ui/asset-price-chart").then((m) => m.AssetPriceChart), { loading: () => <ChartFallback /> });
const BalanceChangeChart = dynamic(() => import("@/modules/portfolio/ui/balance-change-chart").then((m) => m.BalanceChangeChart), { loading: () => <ChartFallback /> });
const PositionAttribution = dynamic(() => import("@/modules/portfolio/ui/position-attribution").then((m) => m.PositionAttribution), { loading: () => <ChartFallback /> });

const SCOPES = ["todas"] as const;

const brlWhole = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const signedPercent = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const sharePercent = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * Edição da posição a partir da página dela (spec 043), com o mesmo formulário
 * da tabela: a posição da competência selecionada, se houver, e o mês, que
 * precisa estar aberto.
 */
export type PositionEditing = {
  position: MonthPosition | null;
  month: PositionFormMonth & { isLocked: boolean };
  occupied: string[];
  catalog: EditingCatalog;
};

export function PositionDetail({
  history,
  editing,
}: {
  history: PositionHistoryView | null;
  editing: PositionEditing | null;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  // Sem rolagem rasa: a faixa de competências mostra só os meses com a posição
  // no recorte escolhido, e o servidor recalcula (spec 075).
  const [scopeParam, setScopeParam] = useQueryState("contas", parseAsStringLiteral(SCOPES).withOptions({ shallow: false }));
  const [form, setForm] = useState({ open: false, key: 0 });
  const [movement, setMovement] = useState<{ open: boolean; key: number; edit: TransactionEdit | null }>({
    open: false,
    key: 0,
    edit: null,
  });
  const [liquidation, setLiquidation] = useState({ open: false, key: 0 });
  // Remover apaga o registro do mês (spec 080); as ações saíram da tabela.
  const [removal, setRemoval] = useState(false);
  const [isDeleting, startDeleting] = useTransition();
  const [isRemoving, startRemoving] = useTransition();
  const [toast, setToast] = useState<EditToastState | null>(null);
  const [isUndoing, startUndo] = useTransition();
  const sequence = useRef(0);
  const dismissToast = useCallback(() => setToast(null), []);
  const backHref = positionsTableHref(searchParams);

  const notify = (result: EditActionResult) =>
    setToast({
      id: ++sequence.current,
      tone: result.ok ? "success" : "error",
      message: result.message,
      undoToken: result.ok ? result.undoToken : undefined,
    });
  const undo = (token: string) =>
    startUndo(async () => {
      const result = await undoChangeAction(token);
      notify(result);
      if (result.ok) {
        router.refresh();
      }
    });

  if (!history) {
    return (
      <div className="mx-auto flex min-h-[60dvh] max-w-xl flex-col items-center justify-center px-5 text-center">
        <span className="grid size-12 place-items-center rounded-2xl border border-border bg-card text-primary">
          <MagnifyingGlassIcon aria-hidden="true" size={22} weight="duotone" />
        </span>
        <h1 className="mt-6 text-2xl font-semibold tracking-[-0.04em]">Posição não encontrada</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Nenhuma competência tem esta combinação de conta e ativo.
        </p>
        <BackLink href={backHref} className="mt-6" />
      </div>
    );
  }

  const scope: "account" | "all" = scopeParam === "todas" && history.all ? "all" : "account";
  const view = scope === "all" && history.all ? history.all : history.account;
  const { summary, slots } = view;
  // Todas as movimentações da posição, não só até o mês selecionado (spec 078):
  // a liquidação aparece como a última, em qualquer mês aberto.
  const transactions = view.transactions;
  const quoted = Boolean(history.quoteSymbol);
  const dollarBalance = history.quoteSymbol === "USD";
  const current = summary.current;
  const snapshot = current ?? lastPresentUpTo(slots, history.selectedMonth) ?? firstPresent(slots);
  const selectedLabel = monthLabel(history.selectedMonth);
  const firstEver = firstPresent(slots)?.month ?? null;
  const allocations = snapshot?.allocations ?? [];
  // Uma classificação só, de 100%, aparece como um selo discreto no cabeçalho,
  // e a cotação ocupa a largura toda (spec 045).
  const singleAllocation = allocations.length === 1 ? allocations[0] : null;
  const classes = singleAllocation ? [] : [...new Set(allocations.map((slice) => slice.assetClass))];
  const editPosition = editing?.position ?? null;
  const editBlocked = !editing
    ? "Indisponível."
    : editing.month.isLocked
      ? `${selectedLabel} está fechado. Abra o mês pelo cadeado para editar.`
      : !editPosition
        ? `Sem a posição em ${selectedLabel}.`
        : null;
  const strategy = snapshot ? (snapshot.strategy ?? NO_STRATEGY) : null;
  // Qualquer posição com saldo no mês aberto pode ser liquidada (spec 076).
  const canLiquidate = editBlocked === null && editPosition !== null && !editPosition.liquidated;
  const usdValue = current && history.usdRate ? current.valueBrl / history.usdRate : null;
  // A posição terminou numa liquidação (spec 076): o selo aparece em qualquer
  // mês dela e leva ao mês da saída, onde fica a retirada total.
  // No próprio mês de uma liquidação, o selo aparece também quando a posição
  // voltou depois.
  const lastSlot = [...slots].reverse().find((slot): slot is PresentSlot => slot.kind === "present") ?? null;
  const exit = current?.liquidated ? current : lastSlot?.liquidated ? lastSlot : null;
  const exitParams = new URLSearchParams(searchParams.toString());
  if (exit) {
    exitParams.set("mes", exit.month);
  }

  return (
    <div className="relative mx-auto w-full max-w-[1472px] px-5 py-8 pb-24 sm:px-7 sm:py-10 xl:px-12 xl:py-12">
      <div className="ambient-glow pointer-events-none absolute top-0 right-0 -z-10 h-[460px] w-[460px]" />

      <header className="flex flex-col gap-6 border-b border-border/70 pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <BackLink href={backHref} />
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.05em] break-words sm:text-[2.65rem]">
            {history.assetName}
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
            <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[length:var(--fs-11)] text-foreground/85">
              {history.ticker ?? "SALDO"}
            </span>
            <span>
              {scope === "all"
                ? `Todas as contas: ${allAccountLabels(history).join(", ")}`
                : history.institutionName}
            </span>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="position-chips">
            {exit ? (
              exit.month === history.selectedMonth ? (
                <span
                  data-testid="position-liquidated"
                  className="inline-flex items-center rounded-full border border-border px-2.5 py-1 text-[length:var(--fs-11)] font-medium text-foreground/85"
                >
                  Liquidada em {formatDayKey(exit.liquidatedOn)}
                </span>
              ) : (
                <Link
                  href={`${pathname}?${exitParams.toString()}`}
                  data-testid="position-liquidated"
                  className="inline-flex items-center rounded-full border border-border px-2.5 py-1 text-[length:var(--fs-11)] font-medium text-foreground/85 outline-none transition-colors hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  Liquidada em {formatDayKey(exit.liquidatedOn)}
                </Link>
              )
            ) : null}
            {singleAllocation ? (
              <span
                title="Rateio: 100% nesta classificação"
                data-testid="position-single-allocation"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[length:var(--fs-11)] text-muted-foreground"
              >
                <span className="size-1.5 rounded-full" style={{ backgroundColor: categoryColor(singleAllocation.assetClass) }} />
                {allocationLabel(singleAllocation)}
                <span className="font-mono text-[length:var(--fs-10)] text-muted-foreground/70">100%</span>
              </span>
            ) : null}
            {classes.map((assetClass) => (
              <span
                key={assetClass}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[length:var(--fs-11)] text-muted-foreground"
              >
                <span className="size-1.5 rounded-full" style={{ backgroundColor: categoryColor(assetClass) }} />
                {assetClass}
              </span>
            ))}
            {strategy ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[length:var(--fs-11)] text-muted-foreground">
                <span className="size-1.5 rounded-full" style={{ backgroundColor: categoryColor(strategy) }} />
                {strategy}
              </span>
            ) : null}
            {history.maturityDate ? (
              <MaturityBadge
                maturityDate={history.maturityDate}
                referenceDay={history.referenceDay}
                className="px-2.5 py-1 text-[length:var(--fs-11)]"
                testId="position-maturity"
              />
            ) : null}
            {/* Liquidez e vencimento ficam no cabeçalho, junto da classificação (spec 073). */}
            {/* Rentabilidade das classificações (spec 079), com o cálculo automático marcado. */}
            {history.rate ? (
              <span
                data-testid="position-rate"
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[length:var(--fs-11)] text-muted-foreground"
              >
                <span className="text-foreground/85">{ratesLabel(history.rate.parts)}</span>
                {history.rate.automatic ? <span className="text-primary">· automático</span> : null}
              </span>
            ) : null}
            {history.liquidity ? (
              <span
                data-testid="position-liquidity"
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[length:var(--fs-11)] text-muted-foreground"
              >
                Liquidez <span className="font-mono text-foreground/85">{history.liquidity}</span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col items-start gap-3 sm:items-end">
          <p className="font-mono text-xs text-muted-foreground">
            {current
              ? `${formatBrl(current.valueBrl)}${usdValue !== null ? ` · US$ ${formatUsd(usdValue)}` : ""}`
              : `Sem a posição em ${selectedLabel}`}
          </p>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {canLiquidate ? (
              <button
                type="button"
                onClick={() => setLiquidation((value) => ({ open: true, key: value.key + 1 }))}
                title={`Retirada total em ${selectedLabel}`}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card/70 px-3.5 text-xs font-semibold text-foreground outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <HandCoinsIcon aria-hidden="true" size={14} weight="bold" />
                Liquidar
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setMovement((value) => ({ open: true, key: value.key + 1, edit: null }))}
              disabled={editBlocked !== null}
              title={editBlocked ?? `Aporte, retirada ou rendimento em ${selectedLabel}`}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card/70 px-3.5 text-xs font-semibold text-foreground outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ArrowsDownUpIcon aria-hidden="true" size={14} weight="bold" />
              Movimentar
            </button>
            <button
              type="button"
              onClick={() => setForm((value) => ({ open: true, key: value.key + 1 }))}
              disabled={editBlocked !== null}
              title={editBlocked ?? `Editar a posição em ${selectedLabel}`}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card/70 px-3.5 text-xs font-semibold text-foreground outline-none transition-colors hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <PencilSimpleIcon aria-hidden="true" size={14} weight="bold" />
              Editar posição
            </button>
            {editBlocked === null ? (
              <button
                type="button"
                onClick={() => setRemoval(true)}
                title={`Remover o registro de ${selectedLabel}`}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card/70 px-3.5 text-xs font-semibold text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <TrashIcon aria-hidden="true" size={14} />
                Remover
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {history.all ? (
        <section
          aria-label="Contas do ativo"
          className="mt-6 flex flex-col gap-3 rounded-2xl border border-border bg-card/60 px-4 py-3 sm:flex-row sm:items-center"
        >
          <div role="group" aria-label="Contas consideradas" className={segmentedRoot({ dense: true, class: "w-fit" })}>
            {(
              [
                { key: "account", label: "Nesta conta" },
                { key: "all", label: "Todas as contas" },
              ] as const
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={scope === option.key}
                onClick={() => void setScopeParam(option.key === "all" ? "todas" : null)}
                className={segmentedItem({ dense: true, active: scope === option.key })}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Também em{" "}
            {history.otherAccounts.map((other, index) => (
              <span key={other.accountId}>
                {index > 0 ? (index === history.otherAccounts.length - 1 ? " e " : ", ") : null}
                <Link
                  href={positionHref(other.accountId, history.assetId, searchParams)}
                  className="rounded-sm text-foreground/85 underline decoration-border underline-offset-4 outline-none transition-colors hover:text-foreground hover:decoration-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {other.label}
                </Link>{" "}
                ({monthRangeLabel(other.firstMonth, other.lastMonth)})
              </span>
            ))}
          </p>
        </section>
      ) : null}

      {summary.state !== "present" ? (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-card/60 px-4 py-3" data-testid="position-absent">
          <InfoIcon aria-hidden="true" className="shrink-0 text-muted-foreground" size={16} weight="duotone" />
          <p className="text-xs text-muted-foreground">
            {summary.state === "before" && firstEver
              ? `A posição entra no histórico em ${monthLabel(firstEver)}; em ${selectedLabel} ainda não existia.`
              : summary.lastPresentMonth
                ? `Sem a posição em ${selectedLabel}${scope === "account" ? " nesta conta" : ""}. Última competência com ela: ${monthLabel(summary.lastPresentMonth)}.`
                : `Sem a posição em ${selectedLabel}.`}
          </p>
        </div>
      ) : null}

      <div className="mt-7">
        <PositionKpis
          summary={summary}
          quoted={quoted}
          quoteSymbol={history.quoteSymbol}
          ticker={history.ticker}
          usdValue={usdValue}
          selectedLabel={selectedLabel}
          firstEver={firstEver}
          dollarBalance={dollarBalance}
          usd={history.usd}
          usdAsset={isUsdTracked(history)}
        />
      </div>

      {/* Ordem da página (specs 073 e 075): evolução; cotação, sozinha na
          largura; variação mensal e de onde veio a variação lado a lado; rateio;
          mês a mês e movimentações, recolhidos. */}
      <section className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7" aria-labelledby="position-evolution-title">
        <h2 id="position-evolution-title" className="text-base font-semibold tracking-[-0.025em]">
          Evolução da posição
        </h2>
        <div className="mt-5">
          <PositionEvolutionChart
            slots={slots}
            selectedMonth={history.selectedMonth}
            quoted={quoted}
            quoteSymbol={history.quoteSymbol}
            ticker={history.ticker}
            scopeLabel={scope}
          />
        </div>
      </section>

      {history.prices && history.quoteSymbol ? (
        <section className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7" aria-labelledby="asset-price-title">
          <h2 id="asset-price-title" className="text-base font-semibold tracking-[-0.025em]">
            {history.quoteSymbol === "USD" ? "Cotação do dólar" : `Cotação de ${history.ticker ?? history.quoteSymbol}`}
          </h2>
          <PriceHistoryNotice state={history.history} />
          <div className="mt-5">
            <AssetPriceChart
              prices={history.prices}
              symbol={history.quoteSymbol}
              selectedMonth={history.selectedMonth}
              averagePriceBrl={summary.averagePriceBrl}
              averageLabel={averagePriceLabel(summary.costSource, dollarBalance)}
              markers={transactions.flatMap((entry) =>
                (entry.kind === "CONTRIBUTION" || entry.kind === "WITHDRAWAL") && entry.unitPriceBrl
                  ? [{ day: entry.occurredOn, kind: entry.kind, unitPriceBrl: entry.unitPriceBrl }]
                  : [],
              )}
            />
          </div>
        </section>
      ) : quoted ? (
        <section className="premium-panel mt-6 rounded-[24px] p-5 sm:p-7" aria-labelledby="asset-price-title">
          <h2 id="asset-price-title" className="text-base font-semibold tracking-[-0.025em]">
            Cotação de {history.ticker ?? history.quoteSymbol}
          </h2>
          <PriceHistoryNotice state={history.history} />
        </section>
      ) : null}

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        <section className="premium-panel rounded-[24px] p-5 sm:p-7" aria-labelledby="balance-change-title">
          <h2 id="balance-change-title" className="text-base font-semibold tracking-[-0.025em]">
            Variação mensal do saldo
          </h2>
          <div className="mt-5">
            <BalanceChangeChart slots={slots} selectedMonth={history.selectedMonth} scope={scope} />
          </div>
        </section>
        <PositionAttribution summary={summary} quoted={quoted} usd={history.usd} />
      </div>

      {singleAllocation ? null : (
        <PositionAllocation slot={snapshot} selectedMonth={history.selectedMonth} classTotals={history.classTotals} />
      )}

      {history.cdi ? <CdiPanel cdi={history.cdi} /> : null}

      <PositionMonthsTable
        slots={slots}
        selectedMonth={history.selectedMonth}
        quoted={quoted}
        quoteSymbol={history.quoteSymbol}
        ticker={history.ticker}
        scope={scope}
        recorded={recordedByMonth(view.transactions)}
      />

      <PositionTransactions
        transactions={transactions}
        quoted={quoted}
        dollars={dollarBalance}
        editableMonthId={editing && !editing.month.isLocked ? editing.month.id : null}
        editableAccountId={history.accountId}
        showAccountLabels={scope === "all"}
        removing={isRemoving}
        onEdit={(entry) =>
          setMovement((value) => ({
            open: true,
            key: value.key + 1,
            edit: {
              id: entry.id,
              kind: entry.kind,
              occurredOn: entry.occurredOn,
              quantity: entry.quantity,
              unitPriceBrl: entry.unitPriceBrl,
              amountBrl: entry.amountBrl,
              amountUsd: entry.amountUsd,
              exchangeRateBrl: entry.exchangeRateBrl,
              note: entry.note,
            },
          }))
        }
        onRemove={(entry) =>
          startRemoving(async () => {
            const result = await removeTransactionAction({ monthId: entry.monthId, transactionId: entry.id });
            notify(result);
          })
        }
      />

      {editing && editPosition ? (
        <LiquidationDialog
          open={liquidation.open}
          onOpenChange={(open) => setLiquidation((value) => ({ ...value, open }))}
          target={{
            positionId: editPosition.id,
            assetName: editPosition.assetName,
            quantity: editPosition.quantity,
            quoteSymbol: editPosition.quoteSymbol,
            totalBrl: editPosition.totalBrl,
          }}
          formKey={liquidation.key}
          month={transactionMonthOf(editing.month.id, editing.month.referenceDate, editing.month.label)}
          onSaved={notify}
        />
      ) : null}

      {editing && editPosition ? (
        <PositionTransactionDialog
          open={movement.open}
          onOpenChange={(open) => setMovement((value) => ({ ...value, open }))}
          target={{
            positionId: editPosition.id,
            assetName: editPosition.assetName,
            quoteSymbol: editPosition.quoteSymbol,
            quantity: editPosition.quantity,
            unitPriceBrl: editPosition.unitPriceBrl,
            totalBrl: editPosition.totalBrl,
            autoIncome: Boolean(editPosition.autoIncome && editPosition.calculationStartDate),
            usdTracked: isUsdTracked(editPosition),
          }}
          edit={movement.edit}
          formKey={movement.key}
          month={transactionMonthOf(editing.month.id, editing.month.referenceDate, editing.month.label)}
          onSaved={notify}
        />
      ) : null}

      {editing ? (
        <PositionFormDialog
          open={form.open}
          onOpenChange={(open) => setForm((value) => ({ ...value, open }))}
          target={editPosition ? { mode: "edit", position: editPosition } : null}
          formKey={form.key}
          catalog={editing.catalog}
          month={editing.month}
          occupied={new Set(editing.occupied)}
          onSaved={notify}
        />
      ) : null}
      {editing && editPosition ? (
        <Dialog.Root open={removal} onOpenChange={(open) => !isDeleting && setRemoval(open)}>
          <Dialog.Portal>
            <Dialog.Backdrop className={backdropClass} />
            <Dialog.Popup className={centeredPopupClass}>
              <Dialog.Title className="text-base font-semibold tracking-[-0.02em]">
                Remover {editPosition.assetName}?
              </Dialog.Title>
              {/* Remover apaga o registro do mês; liquidar encerra a posição com
                  uma retirada total e guarda o histórico (spec 076). */}
              <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">
                Apaga o registro de {editPosition.institutionName} em {selectedLabel}.
                {editPosition.liquidated ? "" : " Para encerrar a posição e manter o histórico, liquide."}
              </Dialog.Description>
              <div className="mt-6 flex flex-wrap justify-end gap-2">
                <Dialog.Close className={secondaryButtonClass} disabled={isDeleting}>
                  Cancelar
                </Dialog.Close>
                {editPosition.liquidated ? null : (
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => {
                      setRemoval(false);
                      setLiquidation((value) => ({ open: true, key: value.key + 1 }));
                    }}
                    className={cn(secondaryButtonClass, "gap-2")}
                  >
                    <HandCoinsIcon aria-hidden="true" size={14} weight="bold" />
                    Liquidar
                  </button>
                )}
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() =>
                    startDeleting(async () => {
                      const result = await removePositionAction({ monthId: editing.month.id, positionId: editPosition.id });
                      setRemoval(false);
                      if (result.ok) {
                        // Sem o registro, a página iria a outro mês: a tabela do
                        // mês mostra o aviso, com o desfazer (spec 080).
                        handOffToast({ tone: "success", message: result.message, undoToken: result.undoToken });
                        router.push(backHref);
                      } else {
                        notify(result);
                      }
                    })
                  }
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-destructive px-3.5 text-xs font-semibold text-white outline-none transition-[background-color,transform] duration-150 hover:bg-destructive/90 focus-visible:ring-3 focus-visible:ring-destructive/40 active:scale-[0.98] disabled:opacity-50"
                >
                  <TrashIcon aria-hidden="true" size={14} />
                  {isDeleting ? "Removendo…" : "Remover"}
                </button>
              </div>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      ) : null}
      <EditToast toast={toast} onDismiss={dismissToast} onUndo={undo} undoing={isUndoing} />
    </div>
  );
}

function PositionKpis({
  summary,
  quoted,
  quoteSymbol,
  ticker,
  usdValue,
  selectedLabel,
  firstEver,
  dollarBalance,
  usd,
  usdAsset,
}: {
  summary: PositionSummary;
  quoted: boolean;
  quoteSymbol: string | null;
  ticker: string | null;
  usdValue: number | null;
  selectedLabel: string;
  firstEver: string | null;
  dollarBalance: boolean;
  usd: PositionHistoryView["usd"];
  /** Ativo cotado em dólar (spec 113): os cards trazem o valor em US$. */
  usdAsset: boolean;
}) {
  const current = summary.current;
  const step = summary.monthStep;
  const applied = summary.appliedBrl ?? null;
  const gain = summary.gainBrl ?? null;
  const gainPercent = gain !== null && applied ? (gain / applied) * 100 : null;
  const average = summary.averagePriceBrl;
  const absent = !current
    ? summary.state === "before" && firstEver
      ? `Entra em ${monthLabel(firstEver)}`
      : `Sem a posição em ${selectedLabel}`
    : null;
  const liquidatedOn = current?.liquidated ? `Liquidada em ${formatDayKey(current.liquidatedOn)}` : null;

  return (
    <section aria-label="Indicadores da posição" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      <KpiCard
        label="Valor da posição"
        testId="position-value"
        valueText={current ? brlWhole.format(current.valueBrl) : "—"}
        icon={<CoinsIcon aria-hidden="true" size={18} weight="duotone" />}
        value={
          current ? (
            <NumberFlow
              value={current.valueBrl}
              format={{ style: "currency", currency: "BRL", maximumFractionDigits: 0 }}
              locales="pt-BR"
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        }
        detail={
          absent ??
          liquidatedOn ??
          (usdAsset && usdValue !== null ? (
            <>
              <span className="block" data-testid="position-quantity">{formatQuantity(current!.quantity, quoteSymbol, ticker)}</span>
              <span className="block">US$ {formatUsd(usdValue)}</span>
            </>
          ) : quoted && current!.priceBrl !== null
            ? `${formatQuantity(current!.quantity, quoteSymbol, ticker)} × ${formatPriceBrl(current!.priceBrl)}`
            : usdValue !== null
              ? `US$ ${formatUsd(usdValue)}`
              : "Saldo em reais")
        }
      />

      {/* Valor aplicado e rendimento (spec 073): o quanto entrou de dinheiro e o
          quanto ele rendeu, com o saldo inicial valendo como aplicação. O preço
          médio fica aqui desde que os destaques saíram (spec 075). */}
      <KpiCard
        label="Valor aplicado"
        testId="position-applied"
        valueText={current && applied !== null ? brlWhole.format(applied) : "—"}
        icon={<HandCoinsIcon aria-hidden="true" size={18} weight="duotone" />}
        value={
          current && applied !== null ? (
            <NumberFlow value={applied} format={{ style: "currency", currency: "BRL", maximumFractionDigits: 0 }} locales="pt-BR" />
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        }
        detail={
          absent ??
          (usd?.ok && usd.performance.costUsd > 0 ? (
            <span
              data-testid="position-usd-cost"
              title={
                usd.performance.averageRate !== null
                  ? `Câmbio médio das compras ${usd.performance.averageRate.toFixed(4).replace(".", ",")}`
                  : "Custo em US$"
              }
            >
              US$ {formatUsd(usd.performance.costUsd)}
            </span>
          ) : quoted && average !== null ? (
            <span data-testid="position-average-price" title={averagePriceLabel(summary.costSource, dollarBalance)}>
              {dollarBalance ? "Câmbio médio" : "Preço médio"} {formatEstimatedPrice(average)}
            </span>
          ) : firstEver ? (
            `Desde ${monthLabel(firstEver)}`
          ) : (
            "—"
          ))
        }
      />

      <KpiCard
        label="Rendimento"
        testId="position-gain"
        valueText={current && gain !== null ? formatSignedBrl(gain) : "—"}
        icon={
          gain !== null && gain < 0 ? (
            <TrendDownIcon aria-hidden="true" size={18} weight="duotone" />
          ) : (
            <TrendUpIcon aria-hidden="true" size={18} weight="duotone" />
          )
        }
        tone={!current || gain === null ? "neutral" : gain >= 0 ? "up" : "down"}
        value={current && gain !== null ? <span>{formatSignedBrl(gain)}</span> : <span className="text-muted-foreground">—</span>}
        detail={
          absent ??
          (gainPercent !== null
            ? signedPercent.format(gainPercent / 100)
            : current?.liquidated
              ? "Realizado na saída"
              : "—")
        }
        footer={<UsdBreakdown usd={usd} />}
      />

      <ChangeKpiCard
        label="Variação no mês"
        testId="position-month-change"
        changeBrl={step?.changeBrl ?? null}
        changePercent={step?.changePercent ?? null}
        detailSuffix={step?.acrossMissing ? `desde ${monthLabel(step.fromMonth)}` : undefined}
        emptyDetail={monthChangeEmpty(summary, selectedLabel)}
        footer={<MonthHighlights summary={summary} quoted={quoted} />}
      />

      <KpiCard
        label="Participação na carteira"
        testId="position-share"
        valueText={current ? sharePercent.format(current.share / 100) : "—"}
        icon={<ChartPieSliceIcon aria-hidden="true" size={18} weight="duotone" />}
        value={
          current ? (
            <NumberFlow
              value={current.share / 100}
              format={{ style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }}
              locales="pt-BR"
            />
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        }
        detail={
          summary.shareChange !== null && summary.previousMonth
            ? `${formatPoints(summary.shareChange)} desde ${monthLabel(summary.previousMonth)}`
            : current
              ? `De ${formatBrl(current.portfolioTotalBrl)} na carteira`
              : `Sem a posição em ${selectedLabel}`
        }
      />
    </section>
  );
}

/** Rótulo do preço médio pela origem do custo (spec 073). */
function averagePriceLabel(costSource: PositionSummary["costSource"], dollarBalance: boolean) {
  const subject = dollarBalance ? "Câmbio médio" : "Preço médio";
  return costSource === "known" ? `${subject} de compra` : costSource === "opening" ? `${subject} com saldo inicial` : `${subject} estimado`;
}

function PriceHistoryNotice({ state }: { state: PositionHistoryView["history"] }) {
  if (state?.state === "pending") {
    return (
      <p data-testid="price-history-pending" className="mt-2 text-[length:var(--fs-11)] text-primary">
        Preparando o histórico de cotações deste ativo. Ele aparece depois da próxima atualização automática, em até
        uma hora.
      </p>
    );
  }

  if (state?.state === "failed") {
    return (
      <p data-testid="price-history-pending" className="mt-2 text-[length:var(--fs-11)] text-destructive">
        O histórico de cotações ainda não foi carregado ({state.error}). A atualização automática tenta de novo uma
        vez por dia.
      </p>
    );
  }

  return null;
}

function BackLink({ href, className }: { href: string; className?: string }) {
  return (
    <Link
      href={href}
      aria-label="Voltar para Posições"
      className={cn(
        "group inline-flex items-center gap-1.5 rounded-md text-[length:var(--fs-11)] font-semibold tracking-[0.16em] text-primary uppercase outline-none transition-colors hover:text-primary/80 focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
    >
      <ArrowLeftIcon
        aria-hidden="true"
        size={12}
        weight="bold"
        className="transition-transform duration-150 group-hover:-translate-x-0.5"
      />
      Posições
    </Link>
  );
}

function monthChangeEmpty(summary: PositionSummary, selectedLabel: string) {
  if (summary.state !== "present") {
    return `Sem a posição em ${selectedLabel}`;
  }

  if (!summary.previousMonth) {
    return "Primeira competência do histórico";
  }

  if (!summary.previousPresent) {
    return `Entrou em ${selectedLabel}; sem a posição em ${monthLabel(summary.previousMonth)}`;
  }

  return "Sem comparação";
}

function firstPresent(slots: HistorySlot[]) {
  return (slots.find((slot) => slot.kind === "present") as PresentSlot | undefined) ?? null;
}

function lastPresentUpTo(slots: HistorySlot[], month: string) {
  const candidates = slots.filter((slot): slot is PresentSlot => slot.kind === "present" && slot.month <= month);
  return candidates.at(-1) ?? null;
}

function allAccountLabels(history: PositionHistoryView) {
  return [history.institutionName, ...history.otherAccounts.map((other) => other.label)];
}

/** AAAA-MM-DD como DD/MM/AAAA. */
function formatDayKey(day: string | null) {
  return day ? day.split("-").reverse().join("/") : "—";
}
