import { Prisma, type PortfolioMonthStatus } from "@/generated/prisma/client";
import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";
import { toMonthParam } from "@/modules/portfolio/presentation/reference-month";

export type PortfolioMonthSummary = {
  id: string;
  month: string;
  referenceDate: Date;
  status: PortfolioMonthStatus;
  totalBrl: number;
  changeBrl: number | null;
  changePercent: number | null;
};

export async function getPortfolioMonths(): Promise<PortfolioMonthSummary[]> {
  const prisma = await getPortfolioDb();

  if (!prisma) {
    return [];
  }

  try {
    // O total de cada competência vem somado pelo banco (spec 117): antes cada chamada trazia todas as
    // posições de todos os meses só para somá-las.
    const [months, sums] = await Promise.all([
      prisma.portfolioMonth.findMany({
        orderBy: { referenceDate: "asc" },
        select: { id: true, referenceDate: true, status: true },
      }),
      prisma.position.groupBy({ by: ["portfolioMonthId"], _sum: { totalBrl: true } }),
    ]);
    const totals = new Map(sums.map((row) => [row.portfolioMonthId, row._sum.totalBrl ?? new Prisma.Decimal(0)]));

    return months.map((month, index) => {
      const total = totals.get(month.id) ?? new Prisma.Decimal(0);
      const previousTotal = index > 0 ? (totals.get(months[index - 1].id) ?? new Prisma.Decimal(0)) : null;
      const change = previousTotal === null ? null : total.minus(previousTotal);

      return {
        id: month.id,
        month: toMonthParam(month.referenceDate),
        referenceDate: month.referenceDate,
        status: month.status,
        totalBrl: total.toNumber(),
        changeBrl: change?.toNumber() ?? null,
        changePercent:
          change === null || previousTotal === null || previousTotal.isZero()
            ? null
            : change.div(previousTotal).mul(100).toNumber(),
      };
    });
  } catch (error) {
    // Falha de leitura não é "sem competências": o erro sobe (spec 117), com o contexto no log.
    console.error("Competências: falha ao ler a carteira.", error);
    throw error;
  }
}
