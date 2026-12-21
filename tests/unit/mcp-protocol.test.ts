import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { negotiateProtocolVersion, parseMessage, protocolHeaderRejection } from "@/modules/mcp/domain/jsonrpc";
import { challengeFromVerifier, isValidCodeChallenge, verifyPkce } from "@/modules/mcp/domain/pkce";
import { isAllowedRedirectUri, redirectUriMatches } from "@/modules/mcp/domain/redirect-uris";
import { hashSecret, newSecret, resolveScope } from "@/modules/mcp/domain/tokens";

// Spec 109: as regras puras do MCP e do OAuth que o protege.

const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
// Exemplo da RFC 7636, apêndice B.
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

test("PKCE S256: bate com o exemplo da RFC e recusa verificador errado ou curto", () => {
  assert.equal(challengeFromVerifier(VERIFIER), CHALLENGE);
  assert.equal(verifyPkce(VERIFIER, CHALLENGE), true);
  assert.equal(verifyPkce(`${VERIFIER}x`, CHALLENGE), false);
  assert.equal(verifyPkce("curto", challengeFromVerifier("curto")), false);
  assert.equal(verifyPkce(VERIFIER, VERIFIER), false);
  assert.equal(isValidCodeChallenge(CHALLENGE), true);
  assert.equal(isValidCodeChallenge("plain-nao-e-sha256"), false);
});

test("endereços de retorno: Claude e loopback valem; o resto, não", () => {
  const env = {};
  for (const ok of [
    "https://claude.ai/api/mcp/auth_callback",
    "https://claude.com/api/mcp/auth_callback",
    "http://localhost:54321/callback",
    "http://127.0.0.1:8080/oauth/callback",
    "http://[::1]:9000/cb",
  ]) {
    assert.equal(isAllowedRedirectUri(ok, env), true, ok);
  }
  for (const bad of [
    "https://evil.example/callback",
    "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://claude.ai/outro",
    "http://claude.ai/api/mcp/auth_callback",
    "https://localhost:3000/cb",
    "http://localhost:3000/cb#frag",
    "http://user:pass@localhost:3000/cb",
    "claude://callback",
    "nao e url",
  ]) {
    assert.equal(isAllowedRedirectUri(bad, env), false, bad);
  }
  assert.equal(isAllowedRedirectUri("https://app.example/cb", { MCP_EXTRA_REDIRECT_URIS: " https://app.example/cb , x" }), true);
  assert.equal(isAllowedRedirectUri("https://app.example/outro", { MCP_EXTRA_REDIRECT_URIS: "https://app.example/cb" }), false);
});

test("comparação do retorno: exata, e no loopback a porta pode mudar", () => {
  assert.equal(redirectUriMatches(["https://claude.ai/api/mcp/auth_callback"], "https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(redirectUriMatches(["http://localhost:1111/callback"], "http://localhost:2222/callback"), true);
  assert.equal(redirectUriMatches(["http://localhost:1111/callback"], "http://localhost:2222/outro"), false);
  assert.equal(redirectUriMatches(["http://localhost:1111/callback"], "http://127.0.0.1:1111/callback"), false);
  assert.equal(redirectUriMatches(["https://claude.ai/api/mcp/auth_callback"], "https://claude.ai/api/mcp/auth_callback?x=1"), false);
  assert.equal(redirectUriMatches(["https://claude.ai/api/mcp/auth_callback"], "https://evil.example/api/mcp/auth_callback"), false);
});

// Spec 134: os dois formatos de retorno do ChatGPT, comparados no texto exato.
test("endereços de retorno do ChatGPT: o fixo e o com identificador; nada parecido", () => {
  const env = {};
  const fixed = "https://chatgpt.com/connector_platform_oauth_redirect";
  const byId = "https://chatgpt.com/connector/oauth/abc-123_XYZ";
  assert.equal(isAllowedRedirectUri(fixed, env), true);
  assert.equal(isAllowedRedirectUri(byId, env), true);
  for (const bad of [
    `${fixed}/`,
    `${fixed}?x=1`,
    "https://chatgpt.com/connector/oauth/",
    "https://chatgpt.com/connector/oauth",
    "https://chatgpt.com/connector/oauth/abc/def",
    "https://chatgpt.com/connector/oauth/abc/",
    "https://chatgpt.com/connector/oauth/..",
    "https://chatgpt.com/connector/oauth/.",
    "https://chatgpt.com/connector/oauth/%2e%2e",
    "https://chatgpt.com/connector/oauth/a%2Fb",
    "https://chatgpt.com/connector/oauth/a\\b",
    "https://chatgpt.com/connector/oauth/abc?x=1",
    "https://chatgpt.com/connector/oauth/abc?",
    "https://chatgpt.com/connector/oauth/abc#",
    "https://chatgpt.com/connector/oauth/abc#f",
    "https://chatgpt.com/connector/oauth/abc\n",
    " https://chatgpt.com/connector/oauth/abc",
    `https://chatgpt.com/connector/oauth/${"a".repeat(129)}`,
    "https://chatgpt.com:443/connector/oauth/abc",
    "https://chatgpt.com:8443/connector/oauth/abc",
    "https://user@chatgpt.com/connector/oauth/abc",
    "http://chatgpt.com/connector/oauth/abc",
    "https://www.chatgpt.com/connector/oauth/abc",
    "https://chatgpt.com.evil.example/connector/oauth/abc",
    "https://evil.example/connector/oauth/abc",
    "https://CHATGPT.com/connector/oauth/abc",
    "https://chatgpt.com/outro/../connector/oauth/abc",
    "https://chatgpt.com/",
  ]) {
    assert.equal(isAllowedRedirectUri(bad, env), false, bad);
  }
  // Na autorização vale o endereço registrado, exatamente.
  assert.equal(redirectUriMatches([byId], byId), true);
  assert.equal(redirectUriMatches([byId], "https://chatgpt.com/connector/oauth/outro"), false);
  assert.equal(redirectUriMatches([byId], fixed), false);
});

test("escopos: offline_access é tolerado e nunca amplia a permissão (spec 134)", () => {
  assert.equal(resolveScope("offline_access"), "leitura");
  assert.equal(resolveScope("leitura offline_access"), "leitura");
  assert.equal(resolveScope("leitura escrita offline_access"), "leitura escrita");
  assert.equal(resolveScope("offline_access admin"), null);
  assert.equal(resolveScope("openid"), null);
});

test("cabeçalho de versão: só a partir de 2026-07-28 é recusado, para o cliente voltar ao initialize (spec 134)", () => {
  const discover = { jsonrpc: "2.0", id: "d-1", method: "server/discover", params: {} };
  const rejection = protocolHeaderRejection("2026-07-28", discover);
  assert.ok(rejection && "error" in rejection);
  assert.equal(rejection.id, "d-1");
  // Não pode ser um erro "moderno" (-32020, -32021, -32022): o cliente ficaria na versão nova.
  assert.equal(rejection.error.code, -32600);
  assert.match(rejection.error.message, /initialize/);
  assert.ok(protocolHeaderRejection("2027-01-01", { jsonrpc: "2.0", id: 1, method: "tools/list" }));
  assert.ok(protocolHeaderRejection("2026-07-28", { jsonrpc: "2.0", method: "notifications/cancelled" }));
  assert.ok(protocolHeaderRejection("2026-07-28", [{ jsonrpc: "2.0", id: 1, method: "initialize" }]));

  // Como antes: sem cabeçalho, versões anteriores (conhecidas ou não) e o próprio initialize.
  for (const header of [null, "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "lixo"]) {
    assert.equal(protocolHeaderRejection(header, discover), null, String(header));
  }
  assert.equal(protocolHeaderRejection("2026-07-28", { jsonrpc: "2.0", id: 1, method: "initialize" }), null);
});

test("tokens: prefixo legível, entropia e hash estável que não revela o segredo", () => {
  const a = newSecret("access");
  const b = newSecret("access");
  assert.match(a, /^pfa_[A-Za-z0-9_-]{43}$/);
  assert.match(newSecret("refresh"), /^pfr_/);
  assert.match(newSecret("code"), /^pfc_/);
  assert.notEqual(a, b);
  assert.equal(hashSecret(a), createHash("sha256").update(a).digest("hex"));
  assert.equal(hashSecret(a), hashSecret(a));
  assert.ok(!hashSecret(a).includes(a.slice(4)));
});

test("JSON-RPC: pedido, notificação, resposta e lixo", () => {
  assert.deepEqual(parseMessage({ jsonrpc: "2.0", id: 1, method: "ping" }), {
    kind: "request",
    message: { jsonrpc: "2.0", id: 1, method: "ping", params: undefined },
  });
  assert.equal(parseMessage({ jsonrpc: "2.0", method: "notifications/initialized" }).kind, "notification");
  assert.equal(parseMessage({ jsonrpc: "2.0", id: 2, result: {} }).kind, "response");
  assert.deepEqual(parseMessage({ jsonrpc: "1.0", id: 3, method: "x" }), { kind: "invalid", id: 3 });
  assert.deepEqual(parseMessage({ jsonrpc: "2.0", id: {}, method: "x" }), { kind: "invalid", id: null });
  assert.equal(parseMessage(null).kind, "invalid");
  assert.equal(parseMessage([]).kind, "invalid");
  assert.equal(parseMessage("texto").kind, "invalid");
});

test("versão do protocolo: usa a do cliente se conhecida, senão a mais nova", () => {
  assert.equal(negotiateProtocolVersion("2025-03-26"), "2025-03-26");
  assert.equal(negotiateProtocolVersion("2024-11-05"), "2024-11-05");
  assert.equal(negotiateProtocolVersion("2099-01-01"), "2025-06-18");
  assert.equal(negotiateProtocolVersion(undefined), "2025-06-18");
});
