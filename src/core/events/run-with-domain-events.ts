import type { AggregateRoot } from "@/core/entities/aggregate-root";
import { DomainEvents } from "@/core/events/domain-events";

// Os eventos de uma unidade de trabalho (spec 142, F7): o repositório chama `track` ao gravar um agregado; se a
// transação confirma, os eventos são publicados depois do commit (quem reage vê o que foi gravado e não segura a
// transação); se ela volta atrás, são descartados.

export type TrackAggregate = (aggregate: AggregateRoot<unknown>) => void;

export async function runWithDomainEvents<T>(run: (track: TrackAggregate) => Promise<T>): Promise<T> {
  const tracked: AggregateRoot<unknown>[] = [];
  const track: TrackAggregate = (aggregate) => {
    DomainEvents.markAggregateForDispatch(aggregate);

    if (!tracked.includes(aggregate)) {
      tracked.push(aggregate);
    }
  };

  let result: T;

  try {
    result = await run(track);
  } catch (error) {
    for (const aggregate of tracked) {
      DomainEvents.discardEventsForAggregate(aggregate.id);
    }
    throw error;
  }

  for (const aggregate of tracked) {
    await DomainEvents.dispatchEventsForAggregate(aggregate.id);
  }

  return result;
}
