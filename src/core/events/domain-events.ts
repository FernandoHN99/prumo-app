import type { AggregateRoot } from "@/core/entities/aggregate-root";
import type { UniqueEntityId } from "@/core/entities/unique-entity-id";
import type { DomainEvent } from "@/core/events/domain-event";

// Publicação dos eventos de domínio (spec 142, F7). O repositório marca o agregado que gravou; a unidade de trabalho
// publica os eventos dele depois do commit, ou os descarta se a transação voltou atrás (`runWithDomainEvents`). Quem reage
// se inscreve pela classe do evento. Um erro num inscrito é registrado e não desfaz a gravação nem impede os
// demais. A chave é a própria classe do evento (e não o nome dela, que o minificador do build pode trocar).

type Handler = (event: DomainEvent) => void | Promise<void>;
export type DomainEventClass<E extends DomainEvent = DomainEvent> = abstract new (...args: never[]) => E;

const handlersMap = new Map<DomainEventClass, Handler[]>();
const markedAggregates: AggregateRoot<unknown>[] = [];

export const DomainEvents = {
  /** Desligado nos testes que não querem efeitos colaterais. */
  shouldRun: true,

  markAggregateForDispatch(aggregate: AggregateRoot<unknown>) {
    if (aggregate.domainEvents.length > 0 && !findMarked(aggregate.id)) {
      markedAggregates.push(aggregate);
    }
  },

  async dispatchEventsForAggregate(id: UniqueEntityId) {
    const aggregate = findMarked(id);

    if (!aggregate) {
      return;
    }

    const events = [...aggregate.domainEvents];
    aggregate.clearEvents();
    unmark(aggregate);

    for (const event of events) {
      await dispatch(event);
    }
  },

  /** A transação voltou atrás: os fatos não aconteceram. */
  discardEventsForAggregate(id: UniqueEntityId) {
    const aggregate = findMarked(id);

    if (aggregate) {
      aggregate.clearEvents();
      unmark(aggregate);
    }
  },

  register<E extends DomainEvent>(callback: (event: E) => void | Promise<void>, eventClass: DomainEventClass<E>) {
    const handlers = handlersMap.get(eventClass) ?? [];
    const handler = callback as Handler;

    if (!handlers.includes(handler)) {
      handlersMap.set(eventClass, [...handlers, handler]);
    }
  },

  clearHandlers() {
    handlersMap.clear();
  },

  clearMarkedAggregates() {
    markedAggregates.splice(0, markedAggregates.length);
  },
};

function findMarked(id: UniqueEntityId) {
  return markedAggregates.find((aggregate) => aggregate.id.equals(id));
}

function unmark(aggregate: AggregateRoot<unknown>) {
  const index = markedAggregates.indexOf(aggregate);

  if (index >= 0) {
    markedAggregates.splice(index, 1);
  }
}

async function dispatch(event: DomainEvent) {
  if (!DomainEvents.shouldRun) {
    return;
  }

  for (const handler of handlersMap.get(event.constructor as DomainEventClass) ?? []) {
    try {
      await handler(event);
    } catch (error) {
      console.error(`Evento ${event.constructor.name}: um inscrito falhou.`, error);
    }
  }
}
