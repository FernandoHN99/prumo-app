import type { Prisma, PortfolioMonthStatus as PrismaMonthStatus } from "@/generated/prisma/client";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { MonthPosition } from "@/modules/portfolio/domain/month-position";
import { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";

// Tradução entre `portfolio_months`/`positions` e o agregado do mês (spec 142; posições desde a F7).

export const PORTFOLIO_MONTH_SELECT = {
  id: true,
  userId: true,
  referenceDate: true,
  status: true,
  closedAt: true,
  autoCreatedAt: true,
  creationNoticeSeenAt: true,
} as const;

export type PortfolioMonthRow = {
  id: string;
  userId: string;
  referenceDate: Date;
  status: PrismaMonthStatus;
  closedAt: Date | null;
  autoCreatedAt: Date | null;
  creationNoticeSeenAt: Date | null;
};

export const PortfolioMonthMapper = {
  toDomain({ id, userId, ...row }: PortfolioMonthRow) {
    return PortfolioMonth.restore({ ...row, ownerId: userId, status: row.status }, new UniqueEntityId(id));
  },

  /** O mês novo, sem as posições. */
  toCreate(month: PortfolioMonth) {
    return { id: month.id.toString(), referenceDate: month.referenceDate, status: month.status, autoCreatedAt: month.autoCreatedAt };
  },

  /** Só o que a entidade pode mudar depois de criada. */
  toUpdate(month: PortfolioMonth) {
    return {
      status: month.status,
      closedAt: month.closedAt,
      creationNoticeSeenAt: month.creationNoticeSeenAt,
    };
  },
};

export const MONTH_POSITION_SELECT = {
  id: true,
  accountId: true,
  assetId: true,
  quantity: true,
  openingQuantity: true,
  calculationStartDate: true,
  unitPriceBrl: true,
  exchangeRateBrl: true,
  totalBrl: true,
  strategy: true,
  asset: { select: { quoteSymbol: true, autoIncome: true } },
  allocations: {
    orderBy: { id: "asc" as const },
    select: { assetClass: true, subclass: true, duration: true, weight: true, ratePercent: true },
  },
} satisfies Prisma.PositionSelect;

type PositionRow = Prisma.PositionGetPayload<{ select: typeof MONTH_POSITION_SELECT }>;

export const MonthPositionMapper = {
  toDomain({ id, ...row }: PositionRow) {
    return MonthPosition.create(row, new UniqueEntityId(id));
  },

  /** A linha de `positions`; o rateio vai à parte (`allocationsToPrisma`). */
  toPrisma(position: MonthPosition, portfolioMonthId: string) {
    return {
      id: position.id.toString(),
      portfolioMonthId,
      accountId: position.accountId,
      assetId: position.assetId,
      quantity: position.quantity,
      openingQuantity: position.openingQuantity,
      calculationStartDate: position.calculationStartDate,
      unitPriceBrl: position.unitPriceBrl,
      exchangeRateBrl: position.exchangeRateBrl,
      totalBrl: position.totalBrl,
      strategy: position.strategy,
    };
  },

  allocationsToPrisma(position: MonthPosition) {
    return position.allocations.map((allocation) => ({ ...allocation, positionId: position.id.toString() }));
  },
};
