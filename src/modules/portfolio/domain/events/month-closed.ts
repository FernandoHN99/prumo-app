import type { DomainEvent } from "@/core/events/domain-event";
import type { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";

// "A competência fechou" (spec 142, F7): pelo job, no último dia (spec 141), ou pelo usuário. É publicado depois do
// commit; quem reage (as notificações, por exemplo) não muda o fechamento.

export type MonthClosedBy = "automatic" | "user";

export class MonthClosedEvent implements DomainEvent {
  readonly occurredAt: Date;

  constructor(
    readonly month: PortfolioMonth,
    readonly closedBy: MonthClosedBy,
    occurredAt: Date,
  ) {
    this.occurredAt = occurredAt;
  }

  getAggregateId() {
    return this.month.id;
  }
}
