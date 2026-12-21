"use client";

import NumberFlow from "@number-flow/react";
import { BankIcon, CurrencyBtcIcon, CurrencyDollarIcon, TrendUpIcon } from "@phosphor-icons/react/dist/ssr";
import { useState, type ReactNode } from "react";

import { KpiCard } from "@/components/product/kpi-card";
import { competenceDate } from "@/lib/competence";
import { Segmented } from "@/components/product/segmented";
import type { OverviewData } from "@/modules/portfolio/application/get-overview-data";
import { formatBrl, formatMonthCompact } from "@/modules/portfolio/presentation/portfolio-format";
import { ChangeKpiCard } from "@/modules/portfolio/ui/kpi-card";
import type { SelicMonthView } from "@/modules/quotes/application/selic-reference";
import { describeSelic, formatSelic } from "@/modules/quotes/presentation/selic-format";

export function OverviewKpis({ overview, selic }: { overview: OverviewData; selic: SelicMonthView | null }) {
  return (
    <section aria-label="Indicadores da competência" className="grid gap-3 sm:grid-cols-2 sm:[&>article:first-child]:col-span-2 lg:grid-cols-3 lg:[&>article:first-child]:col-span-1">
      <KpiCard
        label="Patrimônio total"
        testId="portfolio-total"
        icon={<TrendUpIcon aria-hidden="true" size={18} weight="duotone" />}
        value={
          <NumberFlow
            value={overview.totalBrl}
            format={{ style: "currency", currency: "BRL", maximumFractionDigits: 0 }}
            locales="pt-BR"
          />
        }
        detail={
          overview.totalUsd === null
            ? "Câmbio do mês indisponível"
            : `US$ ${overview.totalUsd.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`
        }
      />

      <PeriodCard overview={overview} kind="change" />
      <PeriodCard overview={overview} kind="return" />

      <div className="metric-card rounded-2xl p-4 sm:col-span-2 sm:p-5 lg:col-span-3">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4 max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4">
          <QuoteBadge
            icon={<CurrencyDollarIcon aria-hidden="true" size={16} weight="duotone" />}
            label="Dólar no mês"
            value={overview.usdRate === null ? "—" : formatBrl(overview.usdRate)}
          />
          <QuoteBadge
            icon={<CurrencyBtcIcon aria-hidden="true" size={16} weight="duotone" />}
            label="Bitcoin no mês"
            value={overview.btcRate === null ? "—" : formatBrl(overview.btcRate)}
          />
          {/* Meta Selic da competência (spec 067): informativa, não remunera posições. */}
          <QuoteBadge
            icon={<BankIcon aria-hidden="true" size={16} weight="duotone" />}
            label="Selic no mês"
            value={formatSelic(selic)}
            detail={describeSelic(selic)}
            testId="selic-month"
          />
          <QuoteBadge label="Posições" value={overview.positionCount.toLocaleString("pt-BR")} />
          <QuoteBadge label="Instituições" value={overview.institutionCount.toLocaleString("pt-BR")} />
        </div>
      </div>
    </section>
  );
}

type Period = "month" | "year" | "all";

const PERIODS = [
  { value: "month", label: "Mês" },
  { value: "year", label: "12 meses" },
  { value: "all", label: "Tudo" },
] as const;

const TEST_IDS = {
  change: { month: "month-change", year: "year-change", all: "period-change" },
  return: { month: "month-return", year: "year-return", all: "period-return" },
};

/** Variação (patrimônio, com aportes) ou Rendimento (sem eles), no período escolhido no próprio card (spec 126). */
function PeriodCard({ overview, kind }: { overview: OverviewData; kind: "change" | "return" }) {
  const [period, setPeriod] = useState<Period>("month");
  // A competência comparada: a pedida ou, sem ela, a anterior mais próxima (spec 140).
  const expected = { month: overview.previousMonth, year: overview.yearAgoMonth, all: overview.periodStart }[period];
  const compared = {
    month: overview.previousComparedMonth,
    year: overview.yearAgoComparedMonth,
    all: overview.periodStart,
  }[period];
  const change = {
    month: [overview.changeBrl, overview.changePercent],
    year: [overview.change12mBrl, overview.change12mPercent],
    all: [overview.changeSinceStartBrl, overview.changeSinceStartPercent],
  }[period];
  const returned = overview.periodReturns[period];
  const [brl, percent] = kind === "change" ? change : [returned?.gainBrl ?? null, returned?.percent ?? null];
  const changeEmpty = {
    month:
      overview.previousMonth === null
        ? "Primeira competência do histórico"
        : `Histórico insuficiente: sem ${formatMonthCompact(overview.previousMonth)}`,
    year: "Histórico insuficiente",
    all: overview.beforePeriodStart ? `O período começa em ${formatMonthCompact(overview.periodStart)}` : "Início do período",
  }[period];

  return (
    <ChangeKpiCard
      label={kind === "change" ? "Variação" : "Rendimento"}
      testId={TEST_IDS[kind][period]}
      changeBrl={brl}
      changePercent={percent}
      detailSuffix={kind === "change" ? changeSuffix(period, expected, compared) : returnSuffix(period, returned)}
      emptyDetail={kind === "change" ? changeEmpty : "Histórico insuficiente"}
      footer={
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Segmented
            dense
            label={kind === "change" ? "Período da variação" : "Período do rendimento"}
            options={PERIODS}
            value={period}
            onChange={setPeriod}
          />
          <span className="text-[length:var(--fs-11)] text-muted-foreground">{kind === "change" ? "com aportes" : "sem aportes"}</span>
        </div>
      }
    />
  );
}

/**
 * Detalhe da variação: "desde Out/25" nos 12 meses e em Tudo; com a competência pedida faltando, o mês de
 * fato comparado e o que faltou, "desde Out/25 · sem Dez/25" (spec 140).
 */
function changeSuffix(period: Period, expected: Date | null, compared: Date | null) {
  if (compared === null) return undefined;
  if (expected !== null && compared.getTime() !== expected.getTime()) {
    return `desde ${formatMonthCompact(compared)} · sem ${formatMonthCompact(expected)}`;
  }
  return period === "month" ? undefined : `desde ${formatMonthCompact(compared)}`;
}

/** Detalhe do rendimento: o mês de início e, atravessando meses sem competência, "aproximado" (spec 140). */
function returnSuffix(period: Period, returned: OverviewData["periodReturns"]["month"]) {
  if (!returned) return undefined;
  const since = period === "month" && !returned.approximate ? "" : `desde ${formatMonthCompact(competenceDate(returned.fromMonth))}`;
  const approximate = returned.approximate
    ? `aproximado, ${returned.missingMonths} ${returned.missingMonths === 1 ? "mês" : "meses"} sem competência`
    : "";
  return [since, approximate].filter(Boolean).join(" · ") || undefined;
}

function QuoteBadge({
  icon,
  label,
  value,
  detail,
  testId,
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  /** Origem do valor, no toque prolongado e para leitores de tela. */
  detail?: string;
  testId?: string;
}) {
  return (
    <div className="flex items-center gap-2.5" title={detail} data-testid={testId}>
      {icon ? (
        <span className="grid size-8 place-items-center rounded-lg bg-primary/8 text-primary">
          {icon}
        </span>
      ) : null}
      <div>
        <p className="text-[length:var(--fs-10)] tracking-[0.12em] text-muted-foreground uppercase">{label}</p>
        <p className="mt-0.5 font-mono text-sm text-foreground">{value}</p>
        {detail ? <p className="sr-only">{detail}</p> : null}
      </div>
    </div>
  );
}
