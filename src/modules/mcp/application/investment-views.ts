import { Prisma } from "@/generated/prisma/client";
import type { AllocationOverview } from "@/modules/portfolio/application/get-allocation-overview";
import type { OverviewData } from "@/modules/portfolio/application/get-overview-data";
import type { AllocationGroup, AllocationRow } from "@/modules/portfolio/domain/rebalance";

// A visão geral e a alocação do MCP no mesmo contrato das tabelas (spec 117): dinheiro em reais vai como
// texto decimal com duas casas ("1234.56"), nunca como número de ponto flutuante. Percentuais, frações,
// contagens e datas ficam como estão. O mapeamento é explícito, campo a campo: `satisfies` faz o compilador
// recusar um campo novo de `OverviewData` ou de `AllocationOverview` que ninguém decidiu como expor.

/** Um número em reais como o texto de duas casas do contrato do MCP. */
export const cents = (value: number) => new Prisma.Decimal(value).toDecimalPlaces(2).toFixed(2);
const centsOrNull = (value: number | null) => (value === null ? null : cents(value));
/** Cotação (reais por dólar ou por bitcoin): o texto exato do número, sem arredondar para centavos. */
const rateOrNull = (value: number | null) => (value === null ? null : new Prisma.Decimal(value).toString());
const centsRecord = (record: Record<string, number>) =>
  Object.fromEntries(Object.entries(record).map(([label, value]) => [label, cents(value)]));

function rowForMcp(row: AllocationRow) {
  return {
    key: row.key,
    label: row.label,
    currentBrl: cents(row.currentBrl),
    currentShare: row.currentShare,
    targetShare: row.targetShare,
    targetBrl: centsOrNull(row.targetBrl),
    differenceShare: row.differenceShare,
    differenceBrl: centsOrNull(row.differenceBrl),
    direction: row.direction,
  } satisfies Record<keyof AllocationRow, unknown>;
}

function groupForMcp(group: AllocationGroup) {
  return {
    key: group.key,
    title: group.title,
    description: group.description,
    rows: group.rows.map(rowForMcp),
  } satisfies Record<keyof AllocationGroup, unknown>;
}

function periodForMcp(period: OverviewData["periodReturns"]["month"]) {
  // Desde a spec 140: a competência de início e se o caminho atravessou meses sem competência.
  return (
    period && {
      percent: period.percent,
      gainBrl: cents(period.gainBrl),
      fromMonth: period.fromMonth,
      approximate: period.approximate,
      missingMonths: period.missingMonths,
    }
  );
}

export function overviewForMcp(data: OverviewData) {
  return {
    referenceDate: data.referenceDate,
    monthStatus: data.monthStatus,
    totalBrl: cents(data.totalBrl),
    totalUsd: centsOrNull(data.totalUsd),
    usdRate: rateOrNull(data.usdRate),
    btcRate: rateOrNull(data.btcRate),
    changeBrl: centsOrNull(data.changeBrl),
    changePercent: data.changePercent,
    previousMonth: data.previousMonth,
    previousComparedMonth: data.previousComparedMonth,
    previousMissing: data.previousMissing,
    change12mBrl: centsOrNull(data.change12mBrl),
    change12mPercent: data.change12mPercent,
    yearAgoMonth: data.yearAgoMonth,
    yearAgoComparedMonth: data.yearAgoComparedMonth,
    yearAgoMissing: data.yearAgoMissing,
    periodStart: data.periodStart,
    beforePeriodStart: data.beforePeriodStart,
    changeSinceStartBrl: centsOrNull(data.changeSinceStartBrl),
    changeSinceStartPercent: data.changeSinceStartPercent,
    positionCount: data.positionCount,
    institutionCount: data.institutionCount,
    offTargetTolerance: data.offTargetTolerance,
    history: data.history.map((point) => ({
      month: point.month,
      date: point.date,
      totalBrl: cents(point.totalBrl),
      byClass: centsRecord(point.byClass),
      byCurrency: centsRecord(point.byCurrency),
    })),
    // Rendimento sem aportes e retiradas (spec 126): fator e percentual são números; o ganho, dinheiro.
    returns: data.returns.map((item) => ({
      month: item.month,
      fromMonth: item.fromMonth,
      spanMonths: item.spanMonths,
      factor: item.factor,
      gainBrl: cents(item.gainBrl),
    })),
    periodReturns: {
      month: periodForMcp(data.periodReturns.month),
      year: periodForMcp(data.periodReturns.year),
      all: periodForMcp(data.periodReturns.all),
    },
    byType: data.byType.map((entry) => ({ label: entry.label, valueBrl: cents(entry.valueBrl), share: entry.share })),
    rebalanceGroups: data.rebalanceGroups.map(groupForMcp),
    // Matriz de subclasse por prazo, em percentual do total da classe: nenhum valor em reais.
    fixedIncomeDuration: data.fixedIncomeDuration,
    classLabels: data.classLabels,
    currencyLabels: data.currencyLabels,
  } satisfies Record<keyof OverviewData, unknown>;
}

export function allocationForMcp(data: AllocationOverview) {
  const flat = (entries: { label: string; value: number }[]) => entries.map((entry) => ({ label: entry.label, value: cents(entry.value) }));
  const nested = (entries: { primary: string; secondary: string | null; value: number }[]) =>
    entries.map((entry) => ({ primary: entry.primary, secondary: entry.secondary, value: cents(entry.value) }));

  return {
    referenceDate: data.referenceDate,
    monthStatus: data.monthStatus,
    totalBrl: cents(data.totalBrl),
    hasTargetPlan: data.hasTargetPlan,
    unclassifiedBrl: cents(data.unclassifiedBrl),
    unclassifiedShare: data.unclassifiedShare,
    aggregates: {
      totalBrl: cents(data.aggregates.totalBrl),
      unclassifiedBrl: cents(data.aggregates.unclassifiedBrl),
      assetClass: flat(data.aggregates.assetClass),
      currency: flat(data.aggregates.currency),
      strategy: flat(data.aggregates.strategy),
      classCurrency: nested(data.aggregates.classCurrency),
      fixedIncome: nested(data.aggregates.fixedIncome),
      variableIncome: nested(data.aggregates.variableIncome),
    },
    // Metas como fração de 0 a 1 do grupo (0,25 = 25%), as mesmas da tabela allocation_targets.
    targets: data.targets,
    tolerance: data.tolerance,
    groups: data.groups.map(groupForMcp),
  } satisfies Record<keyof AllocationOverview, unknown>;
}
