import type { PortfolioMonthStatus as PrismaMonthStatus } from "@/generated/prisma/client";
import { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";

// Tradução entre a linha de `portfolio_months` e a entidade (spec 142).

export const PORTFOLIO_MONTH_SELECT = {
  id: true,
  referenceDate: true,
  status: true,
  closedAt: true,
  autoCreatedAt: true,
  creationNoticeSeenAt: true,
} as const;

export type PortfolioMonthRow = {
  id: string;
  referenceDate: Date;
  status: PrismaMonthStatus;
  closedAt: Date | null;
  autoCreatedAt: Date | null;
  creationNoticeSeenAt: Date | null;
};

export const PortfolioMonthMapper = {
  toDomain(row: PortfolioMonthRow) {
    return PortfolioMonth.restore({ ...row, status: row.status });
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
