import { Entity } from "@/core/entities/entity";
import type { DomainEvent } from "@/core/events/domain-event";

// Raiz de agregado (spec 142, F7): a entidade que responde pelo conjunto (o mês da carteira e as posições dele) e que
// registra os fatos do domínio. Os eventos ficam no agregado; o repositório o marca ao gravá-lo, e a unidade de
// trabalho publica os eventos depois do commit (`runWithDomainEvents`). Um agregado que não chegou a ser gravado não
// publica nada.
export abstract class AggregateRoot<Props> extends Entity<Props> {
  private readonly _domainEvents: DomainEvent[] = [];

  get domainEvents(): readonly DomainEvent[] {
    return this._domainEvents;
  }

  protected addDomainEvent(event: DomainEvent) {
    this._domainEvents.push(event);
  }

  clearEvents() {
    this._domainEvents.splice(0, this._domainEvents.length);
  }
}
