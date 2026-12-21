import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { AggregateRoot } from "@/core/entities/aggregate-root";
import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { WatchedList } from "@/core/entities/watched-list";
import type { DomainEvent } from "@/core/events/domain-event";
import { DomainEvents } from "@/core/events/domain-events";
import { runWithDomainEvents } from "@/core/events/run-with-domain-events";

// Spec 142, F7: as peças do núcleo vindas do repositório de referência.

class NumberList extends WatchedList<number> {
  compareItems(a: number, b: number) {
    return a === b;
  }
}

test("WatchedList: o que entrou e o que saiu desde a carga", () => {
  const list = new NumberList([1, 2, 3]);
  list.add(4);
  list.remove(2);
  assert.deepEqual(list.getItems(), [1, 3, 4]);
  assert.deepEqual(list.getNewItems(), [4]);
  assert.deepEqual(list.getRemovedItems(), [2]);
});

test("WatchedList: tirar um novo o esquece; devolver um que saiu desfaz a saída", () => {
  const list = new NumberList([1, 2]);
  list.add(3);
  list.remove(3);
  list.remove(1);
  list.add(1);
  assert.deepEqual(list.getNewItems(), []);
  assert.deepEqual(list.getRemovedItems(), []);
  assert.deepEqual([...list.getItems()].sort(), [1, 2]);
});

test("WatchedList: trocar a lista inteira calcula a diferença", () => {
  const list = new NumberList([1, 2, 3]);
  list.update([1, 3, 5]);
  assert.deepEqual(list.getNewItems(), [5]);
  assert.deepEqual(list.getRemovedItems(), [2]);
});

class SomethingHappened implements DomainEvent {
  readonly occurredAt = new Date();
  constructor(readonly aggregate: Thing) {}
  getAggregateId() {
    return this.aggregate.id;
  }
}

class Thing extends AggregateRoot<{ name: string }> {
  static create(name: string, id?: UniqueEntityId) {
    return new Thing({ name }, id);
  }
  happen() {
    this.addDomainEvent(new SomethingHappened(this));
  }
}

afterEach(() => {
  DomainEvents.clearHandlers();
  DomainEvents.clearMarkedAggregates();
});

test("eventos: só são publicados quando a gravação manda, e uma vez", async () => {
  const seen: string[] = [];
  DomainEvents.register((event: SomethingHappened) => {
    seen.push(event.aggregate.id.toString());
  }, SomethingHappened);

  const thing = Thing.create("a", new UniqueEntityId("t-1"));
  thing.happen();
  assert.equal(thing.domainEvents.length, 1);
  // Sem gravação, nada é publicado.
  await DomainEvents.dispatchEventsForAggregate(thing.id);
  assert.deepEqual(seen, []);

  await runWithDomainEvents(async (track) => {
    track(thing);
    assert.deepEqual(seen, [], "dentro da transação ainda não publica");
  });
  await DomainEvents.dispatchEventsForAggregate(thing.id);
  assert.deepEqual(seen, ["t-1"]);
  assert.equal(thing.domainEvents.length, 0);
});

test("eventos: descartados quando a transação volta atrás; um inscrito com erro não para os outros", async () => {
  const seen: string[] = [];
  DomainEvents.register(() => {
    throw new Error("falhou");
  }, SomethingHappened);
  DomainEvents.register(() => {
    seen.push("ok");
  }, SomethingHappened);

  const discarded = Thing.create("a");
  discarded.happen();
  await assert.rejects(
    runWithDomainEvents(async (track) => {
      track(discarded);
      throw new Error("rollback");
    }),
  );
  await DomainEvents.dispatchEventsForAggregate(discarded.id);
  assert.deepEqual(seen, []);
  assert.equal(discarded.domainEvents.length, 0);

  const kept = Thing.create("b");
  kept.happen();
  const originalError = console.error;
  console.error = () => {};
  try {
    await runWithDomainEvents(async (track) => track(kept));
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(seen, ["ok"]);
});

test("entidade: mesma identidade, mesma entidade", () => {
  const id = new UniqueEntityId("x");
  assert.ok(Thing.create("a", id).equals(Thing.create("b", new UniqueEntityId("x"))));
  assert.ok(!Thing.create("a").equals(Thing.create("a")));
});
