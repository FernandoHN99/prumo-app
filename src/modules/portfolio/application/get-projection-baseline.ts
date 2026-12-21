import { currentCompetence } from "@/lib/competence";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { readIncomeMonths } from "@/modules/income/application/get-income-ledger";
import { getIncomeDb } from "@/modules/income/application/income-db";
import { monthTotals } from "@/modules/income/domain/income";
import { getMonthFlows } from "@/modules/portfolio/application/get-month-flows";
import { getActivePlan } from "@/modules/portfolio/application/get-allocation-overview";
import { resolvePeriodStart } from "@/modules/portfolio/application/get-overview-data";
import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";
import { getPortfolioMonths } from "@/modules/portfolio/application/get-portfolio-months";
import { buildBaseline, incomeContribution, type ProjectionBaseline } from "@/modules/portfolio/domain/projection";

export type ProjectionStart = {
  /** Patrimônio da competência mais recente, em reais. */
  startBrl: number;
  /** "AAAA-MM" da competência usada como ponto de partida. */
  startMonth: string;
  baseline: ProjectionBaseline;
};

/** O aporte pelo balanço de Recebimentos; nulo com a área desligada ou sem mês completo. */
async function getIncomeContribution() {
  let prisma;

  try {
    prisma = await getIncomeDb();
  } catch (error) {
    if (error instanceof ModuleAccessError) return null;
    throw error;
  }

  const months = (await readIncomeMonths(prisma)).map((month) => {
    const totals = monthTotals(month);

    return {
      month: month.month,
      balanceBrl: totals.balanceCents / 100,
      // Sem salário, ou só com o gasto do vale, o mês está pela metade e distorceria a média.
      complete: totals.netIncomeCents > 0 && (month.cardSpendCents !== null || month.pixSpendCents !== null),
    };
  });

  return incomeContribution(months, currentCompetence());
}

/** Ponto de partida e médias históricas da projeção (spec 124). Nulo sem carteira. */
export async function getProjectionStart(): Promise<ProjectionStart | null> {
  const prisma = await getPortfolioDb();

  if (!prisma) {
    return null;
  }

  const months = await getPortfolioMonths();

  if (months.length === 0) {
    return null;
  }

  const latest = months[months.length - 1];
  // Só o mês aberto mais recente fica de fora: ele é a cópia do anterior reprecificada pelo job. Um mês
  // antigo reaberto continua sendo histórico.
  const closed = latest.status === "DRAFT" ? months.slice(0, -1) : months;
  // O período todo é o mesmo do "Tudo" da Visão geral: o início escolhido nos Ajustes ou a primeira
  // competência da conta (spec 140).
  const plan = await getActivePlan();
  const start = resolvePeriodStart(plan.periodStart, new Date(`${months[0].month}-01T00:00:00Z`))
    .toISOString()
    .slice(0, 7);
  const inPeriod = closed.filter((month) => month.month >= start);
  const flows = await getMonthFlows(prisma, inPeriod.length > 0 ? inPeriod : closed);

  const baseline = buildBaseline(flows);
  const income = await getIncomeContribution();

  return {
    startBrl: latest.totalBrl,
    startMonth: latest.month,
    baseline: income
      ? { ...baseline, averageContributionBrl: income.averageBrl, contributionMonths: income.months, contributionSource: "income" }
      : baseline,
  };
}
