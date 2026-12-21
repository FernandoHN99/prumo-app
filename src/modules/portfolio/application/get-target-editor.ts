import { getPortfolioDb } from "@/modules/portfolio/application/portfolio-db";
import { getAllocationOverview } from "@/modules/portfolio/application/get-allocation-overview";
import type { AllocationAggregates, AllocationGroupKey } from "@/modules/portfolio/domain/rebalance";
import { REDEMPTIONS_BY_CLASS, SUBCLASSES_BY_CLASS } from "@/modules/portfolio/domain/classification";
import { fixedIncomeTaxonomyTargets } from "@/modules/portfolio/domain/default-targets";

export type TargetEditorItem = {
  key: string;
  scope: AllocationGroupKey;
  primaryLabel: string;
  secondaryLabel: string | null;
  percent: number;
};

export type TargetEditorData = {
  /** Última alteração das metas. */
  updatedAt: Date;
  tolerance: number;
  /** Início de "Tudo" escolhido, "AAAA-MM"; nulo: a primeira competência (spec 140). */
  periodStart: string | null;
  /** As competências da carteira, "AAAA-MM", da mais antiga à mais recente. */
  months: string[];
  items: TargetEditorItem[];
  preview: { referenceDate: Date; aggregates: AllocationAggregates } | null;
};

/**
 * Sem plano ativo, `missing`; uma falha ao ler, como uma migração ainda não
 * aplicada, vira `error` com o motivo, em vez de parecer que não há metas.
 */
export type TargetEditorResult =
  | { state: "ready"; editor: TargetEditorData }
  | { state: "missing" }
  | { state: "error"; message: string };

export async function getTargetEditor(referenceDate?: Date): Promise<TargetEditorResult> {
  const prisma = await getPortfolioDb();

  if (!prisma) {
    return { state: "error", message: "O banco de dados não está configurado." };
  }

  try {
    const [active, overview, months] = await Promise.all([
      prisma.targetPlan.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: "desc" },
        select: {
          updatedAt: true,
          tolerancePercent: true,
          periodStart: true,
          targets: {
            orderBy: { key: "asc" },
            select: {
              key: true,
              scope: true,
              primaryLabel: true,
              secondaryLabel: true,
              percentage: true,
            },
          },
        },
      }),
      getAllocationOverview(referenceDate),
      prisma.portfolioMonth.findMany({ orderBy: { referenceDate: "asc" }, select: { referenceDate: true } }),
    ]);

    if (!active) {
      return { state: "missing" };
    }

    const editor: TargetEditorData = {
      updatedAt: active.updatedAt,
      tolerance: active.tolerancePercent.toNumber(),
      periodStart: active.periodStart ? active.periodStart.toISOString().slice(0, 7) : null,
      months: months.map((month) => month.referenceDate.toISOString().slice(0, 7)),
      items: [
        ...active.targets.map((target) => ({
          key: target.key,
          scope: target.scope as AllocationGroupKey,
          primaryLabel: target.primaryLabel,
          secondaryLabel: target.secondaryLabel,
          percent: target.percentage.mul(100).toNumber(),
        })),
        // As subclasses fixas da renda fixa, como o prefixado (spec 079), mesmo
        // sem meta ainda: com 0%, entram no plano ao salvar.
        ...missingFixedIncomeTargets(active.targets).map((target) => ({ ...target, percent: 0 })),
      ],
      preview: overview ? { referenceDate: overview.referenceDate, aggregates: overview.aggregates } : null,
    };

    return { state: "ready", editor };
  } catch (error) {
    // O Prisma começa a mensagem pela chamada que falhou; a última linha diz o
    // motivo, como uma tabela que ainda não existe.
    const reason = error instanceof Error ? error.message.trim().split("\n").filter(Boolean).at(-1) : undefined;
    return { state: "error", message: reason ? reason.slice(0, 240) : "Erro desconhecido." };
  }
}

function missingFixedIncomeTargets(existing: { key: string }[]) {
  const keys = new Set(existing.map((target) => target.key));
  return fixedIncomeTaxonomyTargets(SUBCLASSES_BY_CLASS["Renda Fixa"], REDEMPTIONS_BY_CLASS["Renda Fixa"]).filter(
    (target) => !keys.has(target.key),
  );
}
