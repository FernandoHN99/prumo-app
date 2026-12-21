import type { Notification, Notifier } from "@/modules/notifications/application/ports/notifier";

// Entrega provisória (spec 142, F7): uma linha no log do servidor ou do job, só com o assunto. Sem o destinatário: os
// logs do GitHub Actions de um repositório público são públicos. O e-mail vai substituir este adaptador na composição.
export class LogNotifier implements Notifier {
  async deliver({ title }: Notification) {
    console.info(`Notificação: ${title}`);
  }
}
