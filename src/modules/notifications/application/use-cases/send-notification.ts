import { right, type Either } from "@/core/either";
import type { UseCaseError } from "@/core/use-case-error";
import type { Notification, Notifier } from "@/modules/notifications/application/ports/notifier";

// Envia uma notificação a um usuário (spec 142, F7), como o `SendNotificationUseCase` do `node-nest-forum-api`. Os
// assinantes dos eventos de domínio chamam este caso de uso; o canal é do adaptador.
export class SendNotificationUseCase {
  constructor(private readonly notifier: Notifier) {}

  async execute(notification: Notification): Promise<Either<UseCaseError, { notification: Notification }>> {
    await this.notifier.deliver(notification);
    return right({ notification });
  }
}
