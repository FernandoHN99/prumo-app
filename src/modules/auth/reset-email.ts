import { createHash } from "node:crypto";

// Texto do e-mail de redefinição de senha (spec 106). Funções puras: o envio mesmo
// está em src/lib/email.ts.

const APP_NAME = "Prumo";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function validity(minutes: number) {
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hora" : `${hours} horas`;
  }
  return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
}

export type ResetPasswordEmail = { subject: string; text: string; html: string };

export function buildResetPasswordEmail(input: {
  name: string;
  url: string;
  expiresInMinutes: number;
}): ResetPasswordEmail {
  const name = input.name.trim();
  const greeting = name ? `Olá, ${name}.` : "Olá,";
  const expires = validity(input.expiresInMinutes);
  const intro = "Recebemos um pedido para redefinir a senha da sua conta.";
  const validityLine = `O link vale por ${expires} e só pode ser usado uma vez.`;
  const ignore = "Se você não pediu, ignore este e-mail: a sua senha continua a mesma.";

  const text = [greeting, "", intro, "", "Abra o link para escolher uma nova senha:", input.url, "", validityLine, ignore].join(
    "\n",
  );

  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <div style="max-width:480px;margin:0 auto;padding:28px;background:#ffffff;border-radius:12px;">
      <p style="margin:0 0 4px;font-size:13px;color:#71717a;">${APP_NAME}</p>
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">Redefinir a senha</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5;">${intro}</p>
      <p style="margin:0 0 24px;"><a href="${escapeHtml(input.url)}" style="display:inline-block;padding:12px 20px;background:#18181b;color:#ffffff;border-radius:8px;font-size:15px;font-weight:600;text-decoration:none;">Escolher nova senha</a></p>
      <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#52525b;">${validityLine}</p>
      <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#52525b;">${ignore}</p>
      <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#a1a1aa;word-break:break-all;">Se o botão não abrir, copie este endereço no navegador:<br>${escapeHtml(input.url)}</p>
    </div>
  </body>
</html>`;

  return { subject: `Redefinir a senha do ${APP_NAME}`, text, html };
}

/**
 * Chave de idempotência do envio: o mesmo pedido repetido (nova tentativa do servidor)
 * não manda dois e-mails. Deriva do token por hash, para não expô-lo ao provedor.
 */
export function resetIdempotencyKey(token: string) {
  return `reset-password/${createHash("sha256").update(token).digest("hex").slice(0, 32)}`;
}
