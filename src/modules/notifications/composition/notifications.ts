import { SendNotificationUseCase } from "@/modules/notifications/application/use-cases/send-notification";
import { OnMonthClosed } from "@/modules/notifications/application/subscribers/on-month-closed";
import { LogNotifier } from "@/modules/notifications/infrastructure/log-notifier";

// Raiz de composição das notificações (spec 142, F7): monta os assinantes dos eventos de domínio uma vez por processo.
// As fábricas de quem publica eventos (a virada e a edição da carteira) chamam esta função antes de montar os casos de
// uso.

let registered = false;

export function registerNotificationSubscribers() {
  if (registered) {
    return;
  }

  registered = true;
  new OnMonthClosed(new SendNotificationUseCase(new LogNotifier()));
}
