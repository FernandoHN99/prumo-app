import { Prisma, type PortfolioMonthStatus } from "@/generated/prisma/client";
import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";
import { getMonthFlows } from "@/modules/portfolio/application/get-month-flows";
import {
  latestMonthAtOrBefore,
  monthReturns,
  periodReturn,
  type MonthReturn,
  type PeriodReturn,
} from "@/modules/portfolio/domain/projection";
import { buildAllocationOverview, getActivePlan } from "@/modules/portfolio/application/get-allocation-overview";
import { ASSET_TYPE_LABELS, assetTypeOf } from "@/modules/portfolio/domain/classification";
import {
  buildFixedIncomeDuration,
  type FixedIncomeDuration,
} from "@/modules/portfolio/domain/fixed-income-duration";
import {
  DEFAULT_REBALANCE_TOLERANCE,
  UNCLASSIFIED_LABEL,
  type AllocationGroup,
} from "@/modules/portfolio/domain/rebalance";
import { toMonthParam } from "@/modules/portfolio/presentation/reference-month";
import { readMonthQuoteValues } from "@/modules/quotes/application/month-quote-values";
import { addMonths } from "@/modules/quotes/domain/calendar";

/**
 * Início de "Tudo" (Variação, Rendimento e gráfico) e do histórico da Projeção (spec 140): o mês escolhido
 * nos Ajustes (`target_plans.period_start`) ou, sem ele, a primeira competência da conta. Antes era uma
 * data fixa, out/2023, da carteira do usuário (spec 030), que passou a estar gravada no plano dele.
 */
export function resolvePeriodStart(chosen: Date | null, firstMonth: Date): Date {
  return chosen ?? firstMonth;
}

export type OverviewHistoryPoint = {
  month: string;
  date: Date;
  totalBrl: number;
  byClass: Record<string, number>;
  byCurrency: Record<string, number>;
};

export type OverviewData = {
  referenceDate: Date;
  monthStatus: PortfolioMonthStatus;
  totalBrl: number;
  totalUsd: number | null;
  usdRate: number | null;
  btcRate: number | null;
  changeBrl: number | null;
  changePercent: number | null;
  /** Mês do calendário comparado na variação no mês; nulo antes do histórico. */
  previousMonth: Date | null;
  /** A competência de fato comparada: a do mês anterior ou, sem ela, a anterior mais próxima (spec 140). */
  previousComparedMonth: Date | null;
  previousMissing: boolean;
  change12mBrl: number | null;
  change12mPercent: number | null;
  yearAgoMonth: Date;
  /** A competência de fato comparada nos 12 meses: a exata ou a anterior mais próxima (spec 140). */
  yearAgoComparedMonth: Date | null;
  yearAgoMissing: boolean;
  periodStart: Date;
  /** A competência selecionada é anterior ao início do período. */
  beforePeriodStart: boolean;
  changeSinceStartBrl: number | null;
  changeSinceStartPercent: number | null;
  positionCount: number;
  institutionCount: number;
  offTargetTolerance: number;
  history: OverviewHistoryPoint[];
  /** Rendimento de cada mês, já sem aportes e retiradas (spec 126). */
  returns: MonthReturn[];
  /**
   * Rendimento até a competência: no mês, em 12 meses e desde o início. Atravessa meses sem competência
   * marcado como aproximado (spec 140); nulo sem competência antes do início pedido.
   */
  periodReturns: Record<"month" | "year" | "all", PeriodReturn | null>;
  /** Patrimônio por tipo do ativo na competência (spec 068), do maior para o menor. */
  byType: { label: string; valueBrl: number; share: number }[];
  rebalanceGroups: AllocationGroup[];
  fixedIncomeDuration: FixedIncomeDuration;
  classLabels: string[];
  currencyLabels: string[];
};

const ZERO = new Prisma.Decimal(0);

function addTo(map: Map<string, Prisma.Decimal>, key: string, value: Prisma.Decimal) {
  map.set(key, (map.get(key) ?? ZERO).plus(value));
}

function toRecord(map: Map<string, Prisma.Decimal>) {
  return Object.fromEntries([...map.entries()].map(([key, value]) => [key, value.toNumber()]));
}

export async function getOverviewData(referenceDate?: Date): Promise<OverviewData | null> {
  const prisma = await getPortfolioDb();

  if (!prisma) {
    return null;
  }

  try {
    // Uma leitura só do histórico e do plano (spec 117): a alocação da competência escolhida sai destas
    // mesmas posições, sem outra consulta.
    const [months, plan] = await Promise.all([
      prisma.portfolioMonth.findMany({
        orderBy: { referenceDate: "asc" },
        select: {
          id: true,
          referenceDate: true,
          status: true,
          // Posições liquidadas (spec 076) ficam no histórico, fora do patrimônio.
          positions: {
            where: { quantity: { gt: 0 } },
            select: {
              totalBrl: true,
              strategy: true,
              asset: { select: { baseCurrency: true, assetType: true, quoteSymbol: true, name: true, cashAccount: true } },
              account: { select: { institutionId: true } },
              allocations: { select: { assetClass: true, subclass: true, duration: true, weight: true } },
            },
          },
        },
      }),
      getActivePlan(),
    ]);

    const requestedIndex = referenceDate
      ? months.findIndex((month) => month.referenceDate.getTime() === referenceDate.getTime())
      : -1;
    const selectedIndex = requestedIndex === -1 ? months.length - 1 : requestedIndex;
    const selected = months[selectedIndex];

    if (!selected || selected.positions.length === 0) {
      return null;
    }

    // As somas e as variações são exatas (Decimal); só viram número na borda, para a tela (spec 117).
    const exactTotals = new Map<number, Prisma.Decimal>();
    const history: OverviewHistoryPoint[] = months.map((month) => {
      const byClass = new Map<string, Prisma.Decimal>();
      const byCurrency = new Map<string, Prisma.Decimal>();
      let total = ZERO;

      for (const position of month.positions) {
        total = total.plus(position.totalBrl);
        addTo(byCurrency, position.asset.baseCurrency, position.totalBrl);

        if (position.allocations.length === 0) {
          addTo(byClass, UNCLASSIFIED_LABEL, position.totalBrl);
          continue;
        }

        for (const allocation of position.allocations) {
          addTo(byClass, allocation.assetClass, position.totalBrl.mul(allocation.weight));
        }
      }

      exactTotals.set(month.referenceDate.getTime(), total);

      return {
        month: toMonthParam(month.referenceDate),
        date: month.referenceDate,
        totalBrl: total.toNumber(),
        byClass: toRecord(byClass),
        byCurrency: toRecord(byCurrency),
      };
    });

    // Comparações por meses do calendário (spec 030). Sem a competência do mês de comparação, a mais
    // recente antes dela (spec 140): a tela diz o mês usado e o que faltou.
    const selectedHistory = history[selectedIndex];
    const byMonth = new Map(history.map((point) => [point.month, point]));
    const earlierMonths = history.slice(0, selectedIndex).map((point) => point.month);
    const previousMonth = addMonths(selected.referenceDate, -1);
    const yearAgoMonth = addMonths(selected.referenceDate, -12);
    const compared = (target: Date) => {
      const month = latestMonthAtOrBefore(earlierMonths, toMonthParam(target));
      return month ? (byMonth.get(month) ?? null) : null;
    };
    const previousHistory = compared(previousMonth);
    const yearAgoHistory = compared(yearAgoMonth);
    const periodStart = resolvePeriodStart(plan.periodStart, history[0].date);
    const firstHistory = history.find((point) => point.date.getTime() >= periodStart.getTime()) ?? history[0];
    const beforePeriodStart = selected.referenceDate.getTime() < firstHistory.date.getTime();
    const exact = (point: OverviewHistoryPoint) => exactTotals.get(point.date.getTime()) ?? ZERO;
    const differenceFrom = (point: OverviewHistoryPoint) => exact(selectedHistory).minus(exact(point)).toNumber();
    const changeBrl = previousHistory ? differenceFrom(previousHistory) : null;
    const change12mBrl = yearAgoHistory ? differenceFrom(yearAgoHistory) : null;
    const changeSinceStartBrl =
      selected.referenceDate.getTime() > firstHistory.date.getTime() ? differenceFrom(firstHistory) : null;

    const typeTotals = new Map<string, Prisma.Decimal>();
    for (const position of selected.positions) {
      addTo(typeTotals, ASSET_TYPE_LABELS[assetTypeOf(position.asset)], position.totalBrl);
    }
    const byType = [...typeTotals.entries()]
      .filter(([, valueBrl]) => valueBrl.greaterThan(0))
      .map(([label, value]) => ({
        label,
        valueBrl: value.toNumber(),
        share: selectedHistory.totalBrl === 0 ? 0 : (value.toNumber() / selectedHistory.totalBrl) * 100,
      }))
      .sort((left, right) => right.valueBrl - left.valueBrl);

    const quotes = await readMonthQuoteValues(prisma, selected.referenceDate, ["USD", "BTC"]);
    const usd = quotes.get("USD")?.valueBrl ?? null;
    const usdRate = usd?.toNumber() ?? null;
    const btcRate = quotes.get("BTC")?.valueBrl.toNumber() ?? null;

    const allocation = buildAllocationOverview(selected, plan);
    const returns = monthReturns(
      await getMonthFlows(
        prisma,
        months.map((month) => ({ id: month.id, month: toMonthParam(month.referenceDate) })),
      ),
    );
    const until = (from: Date) => periodReturn(returns, toMonthParam(from), toMonthParam(selected.referenceDate));

    return {
      referenceDate: selected.referenceDate,
      monthStatus: selected.status,
      totalBrl: selectedHistory.totalBrl,
      totalUsd: usd && !usd.isZero() ? exact(selectedHistory).div(usd).toNumber() : null,
      usdRate,
      btcRate,
      changeBrl,
      changePercent:
        changeBrl === null || !previousHistory || previousHistory.totalBrl === 0
          ? null
          : (changeBrl / previousHistory.totalBrl) * 100,
      previousMonth: selectedIndex > 0 ? previousMonth : null,
      previousComparedMonth: previousHistory?.date ?? null,
      previousMissing: selectedIndex > 0 && previousHistory?.date.getTime() !== previousMonth.getTime(),
      change12mBrl,
      change12mPercent:
        change12mBrl === null || !yearAgoHistory || yearAgoHistory.totalBrl === 0
          ? null
          : (change12mBrl / yearAgoHistory.totalBrl) * 100,
      yearAgoMonth,
      yearAgoComparedMonth: yearAgoHistory?.date ?? null,
      yearAgoMissing: yearAgoHistory !== null && yearAgoHistory.date.getTime() !== yearAgoMonth.getTime(),
      periodStart: firstHistory.date,
      beforePeriodStart,
      changeSinceStartBrl,
      changeSinceStartPercent:
        changeSinceStartBrl === null || firstHistory.totalBrl === 0
          ? null
          : (changeSinceStartBrl / firstHistory.totalBrl) * 100,
      positionCount: selected.positions.length,
      institutionCount: new Set(
        selected.positions.map((position) => position.account.institutionId),
      ).size,
      offTargetTolerance: allocation?.tolerance ?? DEFAULT_REBALANCE_TOLERANCE,
      history,
      returns,
      periodReturns: {
        month: until(previousMonth),
        // Como em "Tudo" e no gráfico, meses antes do começo do período não entram.
        year: yearAgoMonth.getTime() >= firstHistory.date.getTime() ? until(yearAgoMonth) : null,
        all: until(firstHistory.date),
      },
      byType,
      rebalanceGroups: allocation?.groups ?? [],
      fixedIncomeDuration: buildFixedIncomeDuration(
        allocation?.aggregates.fixedIncome ?? [],
        allocation?.targets ?? [],
      ),
      classLabels: collectLabels(history, "byClass"),
      currencyLabels: collectLabels(history, "byCurrency"),
    };
  } catch (error) {
    // Falha de leitura não é "sem dados": o erro sobe (spec 117), com o contexto no log.
    console.error("Visão geral: falha ao ler a carteira.", error);
    throw error;
  }
}

function collectLabels(history: OverviewHistoryPoint[], key: "byClass" | "byCurrency") {
  const totals = new Map<string, number>();

  for (const point of history) {
    for (const [label, value] of Object.entries(point[key])) {
      totals.set(label, (totals.get(label) ?? 0) + value);
    }
  }

  return [...totals.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([label]) => label);
}
