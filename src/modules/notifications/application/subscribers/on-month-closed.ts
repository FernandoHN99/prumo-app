import type { EventHandler } from "@/core/events/event-handler";
import { DomainEvents } from "@/core/events/domain-events";
import { formatCompetenceLong } from "@/lib/competence";
import type { SendNotificationUseCase } from "@/modules/notifications/application/use-cases/send-notification";
import { MonthClosedEvent } from "@/modules/portfolio/domain/events/month-closed";
import { toDateKey } from "@/modules/quotes/domain/calendar";

// Quando o job fecha uma competência sozinho (spec 141), o dono fica sabendo. O fechamento feito pelo próprio usuário
// não notifica: foi ele quem fechou.
export class OnMonthClosed implements EventHandler {
  constructor(private readonly sendNotification: SendNotificationUseCase) {
    this.setupSubscriptions();
  }

  setupSubscriptions() {
    DomainEvents.register(this.notify, MonthClosedEvent);
  }

  private readonly notify = async ({ month, closedBy }: MonthClosedEvent) => {
    if (closedBy !== "automatic") {
      return;
    }

    const label = formatCompetenceLong(toDateKey(month.referenceDate).slice(0, 7)).toLowerCase();
    await this.sendNotification.execute({
      recipientId: month.ownerId,
      title: `Investimentos: ${label} fechado`,
      content: `A competência de ${label} foi fechada automaticamente com os valores do último dia do mês. Para corrigir algo, reabra o mês em Investimentos.`,
    });
  };
}
