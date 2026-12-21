import nodemailer from "nodemailer";
import { Resend } from "resend";

// Envio de e-mails transacionais (spec 106). Hoje só a redefinição de senha.
//
//   SMTP_URL        só no desenvolvimento local: envia por SMTP, como `smtp://127.0.0.1:1025`
//                   para o Mailpit do `compose.yaml`, que mostra os e-mails em
//                   http://127.0.0.1:8025 (docs/desenvolvimento-local.md). Tem precedência
//                   sobre o Resend; a produção não a define.
//   RESEND_API_KEY  chave só de envio (resend.com/api-keys). Sem ela (e sem SMTP_URL), nada é
//                   enviado e a interface esconde "Esqueci minha senha".
//   RESEND_FROM     remetente, de um domínio verificado no Resend. O padrão é o remetente
//                   de testes do Resend, que só entrega no e-mail do dono da conta.
//
// Nos testes, RESEND_BASE_URL aponta o SDK para tests/support/fake-resend.mjs.

export const DEFAULT_EMAIL_FROM = "Prumo <onboarding@resend.dev>";

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** O mesmo valor repetido não envia duas vezes (nova tentativa do servidor). */
  idempotencyKey?: string;
};

export function isEmailConfigured(env: Record<string, string | undefined> = process.env) {
  return Boolean(env.SMTP_URL?.trim() || env.RESEND_API_KEY?.trim());
}

export async function sendEmail(message: OutgoingEmail): Promise<void> {
  const from = process.env.RESEND_FROM?.trim() || DEFAULT_EMAIL_FROM;
  const smtpUrl = process.env.SMTP_URL?.trim();

  if (smtpUrl) {
    await sendBySmtp(smtpUrl, from, message);
    return;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("RESEND_API_KEY não está configurada.");
  }

  const resend = new Resend(apiKey);
  // O SDK devolve `{ data, error }` e não lança: o erro precisa ser conferido.
  const { error } = await resend.emails.send(
    { from, to: [message.to], subject: message.subject, text: message.text, html: message.html },
    message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : undefined,
  );

  if (error) {
    throw new Error(`O Resend recusou o e-mail (${error.name}): ${error.message}`);
  }
}

/** Envio local por SMTP (Mailpit). A chave de idempotência vira um cabeçalho, só para consulta. */
async function sendBySmtp(url: string, from: string, message: OutgoingEmail): Promise<void> {
  const transport = nodemailer.createTransport(url);

  await transport.sendMail({
    from,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    headers: message.idempotencyKey ? { "X-Idempotency-Key": message.idempotencyKey } : undefined,
  });
}
