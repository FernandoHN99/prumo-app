import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildBaseline,
  incomeContribution,
  latestMonthAtOrBefore,
  buildMonthFlows,
  contributedOf,
  formatDuration,
  monthReturns,
  monthsToTarget,
  periodReturn,
  project,
  scenarioReturns,
  simulate,
  startingAssumptions,
  type MonthFlow,
  type MonthPosition,
  type ProjectionInput,
} from "@/modules/portfolio/domain/projection";
import { parseTypedNumber } from "@/modules/portfolio/presentation/portfolio-format";

const base: ProjectionInput = {
  startBrl: 100_000,
  monthlyContribution: 1_000,
  contributionGrowthPercent: 0,
  annualReturnPercent: 0,
  inflationPercent: 0,
  months: 12,
};

test("sem retorno nem inflação, o patrimônio soma os aportes", () => {
  const points = project(base);
  assert.equal(points.length, 13);
  assert.equal(points[12].nominalBrl, 112_000);
  assert.equal(points[12].contributedBrl, 12_000);
});

test("o retorno anual compõe: 12% ao ano rende 12% em 12 meses sem aporte", () => {
  const points = project({ ...base, monthlyContribution: 0, annualReturnPercent: 12 });
  assert.ok(Math.abs(points[12].nominalBrl - 112_000) < 1e-6);
});

test("o aporte cresce a cada 12 meses", () => {
  const points = project({ ...base, startBrl: 0, contributionGrowthPercent: 10, months: 24 });
  assert.equal(points[24].contributedBrl, 12_000 + 12_000 * 1.1);
});

test("valores reais descontam o IPCA", () => {
  const points = project({ ...base, startBrl: 100_000, monthlyContribution: 0, inflationPercent: 10, months: 12 });
  assert.ok(Math.abs(points[12].realBrl - 100_000 / 1.1) < 1e-6);
  assert.equal(points[12].nominalBrl, 100_000);
});

test("em valores de hoje, os aportes também são deflacionados: sem ganho real, o rendimento é zero", () => {
  // Retorno igual à inflação e sem aporte: o patrimônio real não muda.
  const flat = project({ ...base, monthlyContribution: 0, annualReturnPercent: 5, inflationPercent: 5 })[12];
  assert.ok(Math.abs(flat.realBrl - base.startBrl) < 1e-6);

  const point = project({ ...base, startBrl: 0, annualReturnPercent: 0, inflationPercent: 10 })[12];
  assert.ok(Math.abs(point.realBrl - point.nominalBrl / 1.1) < 1e-6);
  assert.ok(contributedOf(point, "real") < contributedOf(point, "nominal"));
  assert.equal(contributedOf(point, "nominal"), 12_000);
});

test("tempo até a meta: já atingida, atingida e inalcançável", () => {
  assert.equal(monthsToTarget(base, 50_000, "nominal"), 0);
  assert.equal(monthsToTarget(base, 110_000, "nominal"), 10);
  assert.equal(monthsToTarget({ ...base, monthlyContribution: 0 }, 200_000, "nominal"), null);
});

test("a meta em valores reais demora mais que em nominais", () => {
  const input = { ...base, annualReturnPercent: 8, inflationPercent: 5 };
  const nominal = monthsToTarget(input, 500_000, "nominal");
  const real = monthsToTarget(input, 500_000, "real");
  assert.ok(nominal !== null && real !== null && real > nominal);
});

test("cenários abrem o retorno em pontos percentuais", () => {
  assert.deepEqual(scenarioReturns(10, 2), { pessimistic: 8, base: 10, optimistic: 12 });
});

function history(count: number, growth: number, contribution: number): MonthFlow[] {
  let total = 100_000;
  return Array.from({ length: count }, (_, index) => {
    const month = `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
    if (index > 0) total = total * (1 + growth) + contribution * (1 + growth / 2);
    return { month, totalBrl: total, externalFlowBrl: index > 0 ? contribution : 0, cashIncomeBrl: 0 };
  });
}

test("baseline: retorno histórico anualizado e aporte médio, descontando o fluxo externo", () => {
  const baseline = buildBaseline(history(13, 0.01, 2_000));
  assert.equal(baseline.returnMonths, 12);
  assert.ok(Math.abs(baseline.annualReturnPercent! - (Math.pow(1.01, 12) - 1) * 100) < 1e-6);
  assert.ok(Math.abs(baseline.averageContributionBrl - 2_000) < 1e-6);
});

test("baseline: poucos meses não dão retorno, e mês faltando quebra o encadeamento", () => {
  assert.equal(buildBaseline(history(5, 0.01, 0)).annualReturnPercent, null);
  const gap = history(14, 0.01, 0).filter((_, index) => index !== 7);
  assert.equal(buildBaseline(gap).returnMonths, 11);
});

const held = (key: string, totalBrl: number, transactions: MonthPosition["transactions"] = []): MonthPosition => ({
  key,
  totalBrl,
  transactions,
});
const move = (
  kind: MonthPosition["transactions"][number]["kind"],
  amountBrl: number,
  { quantity = 1, transfer = false } = {},
) => ({ kind, amountBrl, quantity, transfer });

test("fluxo: posição nova conta pelo valor de mercado, e a que some sai pelo valor anterior", () => {
  const [, second] = buildMonthFlows([
    { month: "2026-01", positions: [held("a", 80_000), held("b", 20_000)] },
    // "c" entrou com custo de 40 mil e vale 100 mil; "b" foi removida sem retirada.
    { month: "2026-02", positions: [held("a", 80_000), held("c", 100_000, [move("OPENING", 40_000)])] },
  ]);
  assert.equal(second.externalFlowBrl, 80_000);
  assert.equal(second.totalBrl, 180_000);
});

test("fluxo: aportes e retiradas valem na competência do lançamento; transferência interna se anula", () => {
  const [, second] = buildMonthFlows([
    { month: "2026-01", positions: [held("a", 10_000), held("caixa", 5_000)] },
    {
      month: "2026-02",
      positions: [
        held("a", 0, [move("WITHDRAWAL", 10_000, { transfer: true })]),
        held("caixa", 18_000, [move("CONTRIBUTION", 10_000, { transfer: true }), move("CONTRIBUTION", 3_000)]),
      ],
    },
  ]);
  assert.equal(second.externalFlowBrl, 3_000);
});

test("fluxo: posição nova financiada por transferência não conta como dinheiro de fora", () => {
  const [, second] = buildMonthFlows([
    { month: "2026-01", positions: [held("a", 10_000)] },
    { month: "2026-02", positions: [held("a", 0), held("n", 10_000, [move("CONTRIBUTION", 10_000, { transfer: true })])] },
  ]);
  assert.equal(second.externalFlowBrl, 0);
});

test("dividendo em dinheiro entra no retorno, não no fluxo", () => {
  const flows = buildMonthFlows(
    Array.from({ length: 8 }, (_, index) => ({
      month: `2026-0${index + 1}`,
      positions: [held("a", 10_000, index > 0 ? [move("INCOME", 100, { quantity: 0 })] : [])],
    })),
  );
  assert.equal(flows[3].externalFlowBrl, 0);
  assert.ok(Math.abs(buildBaseline(flows).annualReturnPercent! - (Math.pow(1.01, 12) - 1) * 100) < 1e-6);
});

test("rendimento do período: encadeia os meses, soma o ganho e recusa buraco no caminho", () => {
  const returns = monthReturns(history(13, 0.01, 2_000));
  const year = periodReturn(returns, "2025-01", "2026-01")!;
  assert.ok(Math.abs(year.percent - (Math.pow(1.01, 12) - 1) * 100) < 1e-6);
  const month = periodReturn(returns, "2025-12", "2026-01")!;
  assert.ok(Math.abs(month.percent - 1) < 1e-6);
  assert.ok(Math.abs(month.gainBrl - returns.at(-1)!.gainBrl) < 1e-9);

  assert.equal(periodReturn(returns, "2026-01", "2026-01"), null);
  assert.equal(year.approximate, false);
  assert.equal(year.fromMonth, "2025-01");
});

test("rendimento atravessa mês faltando como um período só, marcado como aproximado (spec 140)", () => {
  // Jul/2025 não existe: o salto jun → ago vira um item de 2 meses.
  const gap = monthReturns(history(13, 0.01, 0).filter((_, index) => index !== 6));
  const jump = gap.find((item) => item.month === "2025-08")!;
  assert.equal(jump.fromMonth, "2025-06");
  assert.equal(jump.spanMonths, 2);
  assert.ok(Math.abs(jump.factor - 1.01 ** 2) < 1e-9);

  const year = periodReturn(gap, "2025-01", "2026-01")!;
  assert.ok(Math.abs(year.percent - (1.01 ** 12 - 1) * 100) < 1e-6);
  assert.equal(year.approximate, true);
  assert.equal(year.missingMonths, 1);
  assert.equal(periodReturn(gap, "2025-08", "2026-01")!.approximate, false);
});

test("rendimento: sem a competência de início, começa na anterior mais próxima (spec 140)", () => {
  const sparse = monthReturns(history(13, 0.01, 0).filter((_, index) => index !== 1));
  // Sem fev/2025: o período pedido desde fev começa em jan, a competência anterior mais próxima.
  const fromFeb = periodReturn(sparse, "2025-02", "2026-01")!;
  assert.equal(fromFeb.fromMonth, "2025-01");
  assert.ok(Math.abs(fromFeb.percent - (1.01 ** 12 - 1) * 100) < 1e-6);
  // Sem competência nenhuma antes do início pedido, não há rendimento.
  assert.equal(periodReturn(sparse, "2024-06", "2026-01"), null);
});

test("competência de comparação: a exata ou a anterior mais próxima (spec 140)", () => {
  const months = ["2023-06", "2025-10", "2026-02", "2026-07"];
  assert.equal(latestMonthAtOrBefore(months, "2026-02"), "2026-02");
  assert.equal(latestMonthAtOrBefore(months, "2025-12"), "2025-10");
  assert.equal(latestMonthAtOrBefore(months, "2023-05"), null);
});

test("baseline da projeção ignora os saltos: só meses consecutivos (spec 140)", () => {
  const gap = history(14, 0.01, 0).filter((_, index) => index !== 7);
  assert.equal(buildBaseline(gap).returnMonths, 11);
});

test("cenários: o pessimista nunca passa de -99% ao ano", () => {
  assert.equal(scenarioReturns(-90, 20).pessimistic, -99);
  assert.equal(scenarioReturns(10, 2).pessimistic, 8);
});

test("valor digitado: aceita milhar, vírgula, sinal e unidade; recusa o que não é número", () => {
  assert.equal(parseTypedNumber("3.500"), 3500);
  assert.equal(parseTypedNumber("R$ 1.000.000"), 1_000_000);
  assert.equal(parseTypedNumber("3256,50"), 3256.5);
  assert.equal(parseTypedNumber("-13,46%"), -13.46);
  assert.equal(parseTypedNumber("−5"), -5);
  assert.equal(parseTypedNumber("12.5"), 12.5);
  assert.equal(parseTypedNumber("10 anos"), 10);
  assert.equal(parseTypedNumber(""), null);
  assert.equal(parseTypedNumber("abc"), null);
});

test("baseline: o retorno usa o histórico inteiro, sem janela de meses", () => {
  assert.equal(buildBaseline(history(40, 0.01, 0)).returnMonths, 39);
});

// A simulação que a tela e o MCP compartilham (spec 127).

const assumptions = { startBrl: 10_000, monthlyContribution: 1_000, contributionGrowthPercent: 0, annualReturnPercent: 0, inflationPercent: 0 };

test("simulação pelo prazo: três cenários até o fim, e o resultado é o do último mês", () => {
  const result = simulate({ ...assumptions, annualReturnPercent: 10, spreadPoints: 2, basis: "nominal", goal: { years: 3 } });
  assert.deepEqual(result.returns, { pessimistic: 8, base: 10, optimistic: 12 });
  assert.equal(result.targets, null);
  assert.equal(result.months, 36);
  assert.equal(result.focusMonth, 36);
  assert.equal(result.series.base.length, 37);
  assert.ok(result.series.pessimistic[36].nominalBrl < result.series.base[36].nominalBrl);
  assert.ok(result.series.base[36].nominalBrl < result.series.optimistic[36].nominalBrl);
});

test("simulação pela meta: o foco é o mês em que a base chega, e as séries vão até o fim daquele ano", () => {
  const result = simulate({ ...assumptions, spreadPoints: 0, basis: "nominal", goal: { targetBrl: 25_000 } });
  assert.deepEqual(result.targets, { pessimistic: 15, base: 15, optimistic: 15 });
  assert.equal(result.focusMonth, 15);
  assert.equal(result.months, 24);
});

test("simulação pela meta já atingida ou fora de alcance", () => {
  const reached = simulate({ ...assumptions, spreadPoints: 0, basis: "nominal", goal: { targetBrl: 5_000 } });
  assert.deepEqual([reached.focusMonth, reached.months], [0, 12]);

  const never = simulate({ ...assumptions, monthlyContribution: 0, spreadPoints: 0, basis: "nominal", goal: { targetBrl: 20_000 } });
  assert.equal(never.targets?.base, null);
  assert.deepEqual([never.focusMonth, never.months], [600, 600]);
});

test("premissas de partida: o histórico em duas casas, e o padrão quando ele é curto", () => {
  const baseline = { annualReturnPercent: 12.3456, returnMonths: 20, averageContributionBrl: 1_234.567, contributionMonths: 12, contributionSource: "income" as const };
  assert.deepEqual(startingAssumptions(baseline), { annualReturnPercent: 12.35, monthlyContribution: 1_234.57 });
  assert.deepEqual(startingAssumptions({ ...baseline, annualReturnPercent: null }), { annualReturnPercent: 10, monthlyContribution: 1_234.57 });
  assert.deepEqual(startingAssumptions(undefined), { annualReturnPercent: 10, monthlyContribution: 0 });
});

test("tempo até a meta por extenso", () => {
  assert.equal(formatDuration(null), "Mais de 50 anos");
  assert.equal(formatDuration(0), "Já atingida");
  assert.equal(formatDuration(1), "1 mês");
  assert.equal(formatDuration(24), "2 anos");
  assert.equal(formatDuration(15), "1 ano e 3 meses");
});

test("aporte médio: é o que entrou na carteira; passar dinheiro para um ativo novo não diminui", () => {
  // 8 mil saem de "a" e viram "c", junto com 3 mil novos: entraram 3 mil.
  const flows = buildMonthFlows([
    { month: "2026-01", positions: [held("a", 10_000)] },
    { month: "2026-02", positions: [held("a", 2_000, [move("WITHDRAWAL", 8_000)]), held("c", 11_000, [move("OPENING", 11_000)])] },
  ]);
  assert.equal(buildBaseline(flows).averageContributionBrl, 3_000);
});

const income = (month: string, balanceBrl: number, complete = true) => ({ month, balanceBrl, complete });

test("aporte por Recebimentos: média do balanço dos últimos 12 meses completos, sem o mês corrente", () => {
  const months = [
    ...Array.from({ length: 14 }, (_, index) => income(`2025-${String(index + 1).padStart(2, "0")}`, index < 2 ? 100_000 : 6_000)).slice(0, 12),
    income("2026-01", 6_000),
    income("2026-02", 6_000),
    // Mês só com entradas (gastos ainda não lançados) e mês corrente ficam de fora.
    income("2026-03", 20_000, false),
    income("2026-04", 50_000),
  ];
  assert.deepEqual(incomeContribution(months, "2026-04"), { averageBrl: 6_000, months: 12 });
});

test("aporte por Recebimentos: balanço negativo conta, a média não fica abaixo de zero, e sem mês completo não há média", () => {
  assert.deepEqual(incomeContribution([income("2026-01", 3_000), income("2026-02", -1_000)], "2026-03"), { averageBrl: 1_000, months: 2 });
  assert.deepEqual(incomeContribution([income("2026-01", -5_000)], "2026-03"), { averageBrl: 0, months: 1 });
  assert.equal(incomeContribution([income("2026-01", 9_000, false)], "2026-03"), null);
});
