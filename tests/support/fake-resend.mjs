// Resend de mentira para os testes locais (spec 106): recebe o `POST /emails` do SDK e
// guarda a mensagem, para o teste ler o link de redefinição sem mandar e-mail de verdade.
// Nada sai da máquina.
//
//   node tests/support/fake-resend.mjs            (porta 4020; configuração `resend-falso`)
//   RESEND_BASE_URL=http://127.0.0.1:4020 RESEND_API_KEY=qualquer-coisa pnpm dev
//
//   GET /emails/last?to=<endereço>   a última mensagem para o endereço (404 se não houver)
//   GET /emails/count?to=<endereço>  quantas mensagens distintas chegaram para ele
//
// O mesmo `Idempotency-Key` repetido devolve o mesmo id sem guardar outra mensagem, como o
// Resend. Um destinatário que comece com "recusado" recebe 403, para testar a falha de envio.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT ?? 4020);

/** @type {{ id: string; key: string | null; message: Record<string, unknown> }[]} */
const sent = [];

const recipients = (message) => (Array.isArray(message.to) ? message.to : [message.to]).map(String);

createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const send = (status, payload) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${PORT}`);

    if (request.method === "POST" && url.pathname === "/emails") {
      if (!request.headers.authorization?.startsWith("Bearer ")) {
        return send(401, { name: "missing_api_key", message: "Missing API key.", statusCode: 401 });
      }

      const message = JSON.parse(body || "{}");
      const key = request.headers["idempotency-key"] ?? null;
      const repeated = key ? sent.find((entry) => entry.key === key) : undefined;

      if (repeated) {
        return send(200, { id: repeated.id });
      }
      if (recipients(message).some((address) => address.startsWith("recusado"))) {
        return send(403, { name: "validation_error", message: "Destinatário recusado pelo teste.", statusCode: 403 });
      }

      const id = randomUUID();
      sent.push({ id, key: typeof key === "string" ? key : null, message });
      return send(200, { id });
    }

    if (request.method === "GET" && url.pathname === "/emails/last") {
      const to = url.searchParams.get("to") ?? "";
      const match = [...sent].reverse().find((entry) => recipients(entry.message).includes(to));
      return match ? send(200, { id: match.id, ...match.message }) : send(404, { message: "nenhuma mensagem" });
    }

    if (request.method === "GET" && url.pathname === "/emails/count") {
      const to = url.searchParams.get("to") ?? "";
      return send(200, { count: sent.filter((entry) => recipients(entry.message).includes(to)).length });
    }

    send(404, { message: "rota desconhecida" });
  });
}).listen(PORT, "127.0.0.1", () => console.info(`Resend de mentira em http://127.0.0.1:${PORT}`));
