import assert from "node:assert/strict";
import { test } from "node:test";

import { POST } from "@/app/api/oauth/revoke/route";

// Spec 109, revisão do Codex: revogar não pode anunciar sucesso quando o banco falha, senão o cliente
// descarta os tokens achando que perderam a validade. Sem DATABASE_URL (nenhum .env é carregado aqui), a
// gravação falha como numa indisponibilidade do banco.
delete process.env.DATABASE_URL;

function revoke(body: string, host = "localhost:3000") {
  return POST(
    new Request(`http://${host}/api/oauth/revoke`, {
      method: "POST",
      headers: { host, "content-type": "application/x-www-form-urlencoded" },
      body,
    }),
  );
}

test("falha de infraestrutura na revogação responde 503, para o cliente tentar de novo", async () => {
  const response = await revoke("token=pfa_qualquer&client_id=x");
  assert.equal(response.status, 503);
  assert.equal(((await response.json()) as { error: string }).error, "temporarily_unavailable");
});

test("sem token é 400, e host que não é do app é recusado antes de qualquer gravação", async () => {
  assert.equal((await revoke("client_id=x")).status, 400);
  assert.equal((await revoke("token=abc", "evil.example")).status, 400);
});
