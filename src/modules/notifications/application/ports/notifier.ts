// Porta da entrega de notificações (spec 142, F7): quem recebe, o assunto e o texto. Hoje só registra no log
// (`LogNotifier`); o e-mail entra como outro adaptador, sem mudar quem notifica.

export type Notification = { recipientId: string; title: string; content: string };

export interface Notifier {
  deliver(notification: Notification): Promise<void>;
}
