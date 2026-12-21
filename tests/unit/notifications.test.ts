import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { UniqueEntityId } from "@/core/entities/unique-entity-id";
import { DomainEvents } from "@/core/events/domain-events";
import { runWithDomainEvents } from "@/core/events/run-with-domain-events";
import type { Notification, Notifier } from "@/modules/notifications/application/ports/notifier";
import { OnMonthClosed } from "@/modules/notifications/application/subscribers/on-month-closed";
import { SendNotificationUseCase } from "@/modules/notifications/application/use-cases/send-notification";
import { PortfolioMonth } from "@/modules/portfolio/domain/portfolio-month";

// Spec 142, F7: o assinante de "competência fechada" notifica o dono quando o job fecha o mês.

class InMemoryNotifier implements Notifier {
  delivered: Notification[] = [];
  async deliver(notification: Notification) {
    this.delivered.push(notification);
  }
}

afterEach(() => {
  DomainEvents.clearHandlers();
  DomainEvents.clearMarkedAggregates();
});

const openMonth = () =>
  PortfolioMonth.restore(
    {
      ownerId: "user-1",
      referenceDate: new Date("2026-11-01T00:00:00.000Z"),
      status: "DRAFT",
      closedAt: null,
      autoCreatedAt: null,
      creationNoticeSeenAt: null,
    },
    new UniqueEntityId("nov"),
  );

test("fechado pelo job: o dono recebe a notificação depois do commit", async () => {
  const notifier = new InMemoryNotifier();
  new OnMonthClosed(new SendNotificationUseCase(notifier));
  const month = openMonth();

  await runWithDomainEvents(async (track) => {
    month.close(new Date("2026-12-01T03:00:00.000Z"), "automatic");
    track(month);
    assert.equal(notifier.delivered.length, 0);
  });

  assert.equal(notifier.delivered.length, 1);
  assert.equal(notifier.delivered[0].recipientId, "user-1");
  assert.match(notifier.delivered[0].title, /novembro de 2026 fechado/);
});

test("fechado pelo próprio usuário: sem notificação", async () => {
  const notifier = new InMemoryNotifier();
  new OnMonthClosed(new SendNotificationUseCase(notifier));
  const month = openMonth();

  await runWithDomainEvents(async (track) => {
    month.close(new Date("2026-12-05T15:00:00.000Z"), "user");
    track(month);
  });

  assert.equal(notifier.delivered.length, 0);
});
