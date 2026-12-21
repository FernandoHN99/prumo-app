import { competenceOf, currentCompetence } from "@/lib/competence";
import { decimalToCents } from "@/lib/money";
import { getPensionDb } from "@/modules/pension/application/pension-db";
import type { PensionContribution, WorkedPeriod } from "@/modules/pension/domain/pension";
import { assetTypeOf } from "@/modules/portfolio/domain/classification";

export type PensionData = {
  contributions: PensionContribution[];
  periods: WorkedPeriod[];
  /** Mês corrente, que define o ano mostrado por padrão. */
  currentCompetence: string;
};

/**
 * Aportes nas posições de Previdência e os holerites de Recebimentos (spec
 * 089). Aporte é o saldo inicial ou um aporte, sem as pernas de transferência
 * interna (spec 059), como conta `recordedByMonth`. O tipo do ativo vem de
 * `assetTypeOf`, que também reconhece os ativos antigos sem tipo.
 */
export async function getPensionData(now = new Date()): Promise<PensionData> {
  const prisma = await getPensionDb();
  const assets = await prisma.asset.findMany({
    select: { id: true, name: true, assetType: true, quoteSymbol: true, baseCurrency: true, cashAccount: true },
  });
  const pensionIds = assets.filter((asset) => assetTypeOf(asset) === "pension").map((asset) => asset.id);

  const [transactions, payslips] = await Promise.all([
    pensionIds.length === 0
      ? Promise.resolve([])
      : prisma.positionTransaction.findMany({
          where: { kind: { in: ["OPENING", "CONTRIBUTION"] }, transferId: null, position: { assetId: { in: pensionIds } } },
          orderBy: [{ occurredOn: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            kind: true,
            occurredOn: true,
            amountBrl: true,
            position: {
              select: {
                accountId: true,
                assetId: true,
                asset: { select: { name: true } },
                account: { select: { institution: { select: { name: true } } } },
              },
            },
          },
        }),
    // Só o que o limite usa dos holerites (spec 119): sem entradas, anexos nem horas do mês, e sem o líquido,
    // que a Previdência nunca lê (spec 107) e que, antes, ia junto para o navegador.
    prisma.incomePayslip.findMany({
      orderBy: [{ startsOn: "asc" }, { endsOn: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        kind: true,
        label: true,
        employer: true,
        startsOn: true,
        endsOn: true,
        grossSalary: true,
        prorated: true,
        taxable: true,
        month: { select: { month: true } },
      },
    }),
  ]);

  return {
    contributions: transactions.map((transaction) => ({
      id: transaction.id,
      occurredOn: transaction.occurredOn.toISOString().slice(0, 10),
      kind: transaction.kind as PensionContribution["kind"],
      amountCents: decimalToCents(transaction.amountBrl),
      assetName: transaction.position.asset.name,
      institutionName: transaction.position.account.institution.name,
      accountId: transaction.position.accountId,
      assetId: transaction.position.assetId,
    })),
    periods: payslips.map(({ grossSalary, startsOn, endsOn, month, ...payslip }) => ({
      ...payslip,
      startsOn: startsOn.toISOString().slice(0, 10),
      endsOn: endsOn.toISOString().slice(0, 10),
      grossCents: decimalToCents(grossSalary),
      month: competenceOf(month.month),
    })),
    currentCompetence: currentCompetence(now),
  };
}
