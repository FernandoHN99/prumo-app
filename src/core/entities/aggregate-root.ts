import { Entity } from "@/core/entities/entity";
import type { DomainEvent } from "@/core/events/domain-event";
import { DomainEvents } from "@/core/events/domain-events";

// Raiz de agregado (spec 142, F7): a entidade que responde pelo conjunto (o mês da carteira e as posições dele) e que
// registra os fatos do domínio. Os eventos ficam guardados até a gravação dar certo; quem os publica é a unidade de
// trabalho, depois do commit (`DomainEvents.dispatchEventsForAggregate`).
export abstract class AggregateRoot<Props> extends Entity<Props> {
  private readonly _domainEvents: DomainEvent[] = [];

  get domainEvents(): readonly DomainEvent[] {
    return this._domainEvents;
  }

  protected addDomainEvent(event: DomainEvent) {
    this._domainEvents.push(event);
    DomainEvents.markAggregateForDispatch(this);
  }

  clearEvents() {
    this._domainEvents.splice(0, this._domainEvents.length);
  }
}
