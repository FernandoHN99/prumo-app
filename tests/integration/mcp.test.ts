import "../support/env";

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { databaseSchema, getPrismaClient } from "@/lib/prisma";
import {
  authenticateBearer,
  checkAuthorizeRequest,
  exchangeAuthorizationCode,
  issueAuthorizationCode,
  listConnections,
  OAuthError,
  refreshTokens,
  registerClient,
  revokeAllConnections,
  revokeByToken,
  revokeConnection,
  type McpPrincipal,
  type TokenResponse,
} from "@/modules/mcp/application/oauth";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { challengeFromVerifier } from "@/modules/mcp/domain/pkce";

// Spec 109, no banco: só roda no schema descartável `teste`
// (pnpm db:test-schema create teste). Em public, é ignorado sem gravar nada.
const isolated = databaseSchema(process.env.DATABASE_URL ?? "") === "teste";
const prisma = getPrismaClient()!;
const ORIGIN = "http://localhost:3140";
const REDIRECT = "http://localhost:51234/callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const alice = randomUUID();
const bob = randomUUID();
const cleanupClients: string[] = [];

before(async () => {
  if (!isolated) return;
  await prisma.user.createMany({
    data: [
      { id: alice, name: "Alice", email: `${alice}@example.test` },
      { id: bob, name: "Bob", email: `${bob}@example.test` },
    ],
  });
  // Investimentos e Gastos familiares são áreas ligadas pelo usuário (spec 121).
  await prisma.moduleGrant.createMany({
    data: [
      { userId: alice, module: "FAMILY_EXPENSES" },
      { userId: alice, module: "INVESTMENTS" },
      { userId: bob, module: "INVESTMENTS" },
    ],
  });
  await prisma.institution.createMany({
    data: [
      { userId: alice, name: "Banco A1", normalizedName: "banco a1" },
      { userId: alice, name: "Banco A2", normalizedName: "banco a2" },
      { userId: bob, name: "Banco do Bob", normalizedName: "banco do bob" },
    ],
  });
  await prisma.familyContact.create({ data: { userId: alice, name: "Maria", normalizedName: "maria" } });
  await prisma.asset.create({
    data: { userId: alice, normalizedKey: "aaa", name: "Ativo AAA", baseCurrency: "BRL", quoteSymbol: "AAA" },
  });
  const common = { referenceDate: new Date("2026-10-01"), instrumentType: "STOCK", baseCurrency: "BRL", valueBrl: "10.5" };
  await prisma.marketQuote.createMany({
    data: [
      { ...common, symbol: "AAA" },
      { ...common, symbol: "ZZZ-DE-OUTRO" },
    ],
  });
});

after(async () => {
  if (!isolated) return;
  await prisma.marketQuote.deleteMany({ where: { symbol: { in: ["AAA", "ZZZ-DE-OUTRO"] } } });
  await prisma.user.deleteMany({ where: { id: { in: [alice, bob] } } });
  await prisma.mcpClient.deleteMany({ where: { id: { in: cleanupClients } } });
  await prisma.$disconnect();
});

async function register(name = "Claude Code (teste)", redirect = REDIRECT) {
  const client = await registerClient({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: "none" });
  cleanupClients.push(client.client_id);
  return client;
}

function authorizeParams(clientId: string, extra: Record<string, string | undefined> = {}) {
  return {
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challengeFromVerifier(VERIFIER),
    code_challenge_method: "S256",
    state: "abc",
    resource: `${ORIGIN}/api/mcp`,
    ...extra,
  };
}

async function connect(userId: string, name?: string) {
  const client = await register(name);
  const check = await checkAuthorizeRequest(authorizeParams(client.client_id), ORIGIN);
  assert.ok(check.ok);
  const back = new URL(await issueAuthorizationCode(userId, check.request, ORIGIN));
  const tokens = await exchangeAuthorizationCode(
    { grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: VERIFIER, client_id: client.client_id, redirect_uri: REDIRECT },
    ORIGIN,
  );
  return { client, tokens, back };
}

const bearer = (tokens: TokenResponse) => `Bearer ${tokens.access_token}`;
const rejectsWith = (code: string) => (error: unknown) => error instanceof OAuthError && error.code === code;

test("registro: retornos recusados e grants sem código; repetir devolve o mesmo cliente", { skip: !isolated }, async () => {
  const first = await register("Claude Code (registro)");
  const again = await registerClient({ client_name: "Claude Code (registro)", redirect_uris: [REDIRECT] });
  assert.equal(again.client_id, first.client_id);
  assert.equal(first.token_endpoint_auth_method, "none");

  for (const bad of ["https://evil.example/cb", "http://evil.example/cb", "javascript:alert(1)", "http://localhost:1/cb#x"]) {
    await assert.rejects(registerClient({ client_name: "x", redirect_uris: [bad] }), rejectsWith("invalid_redirect_uri"), bad);
  }
  await assert.rejects(registerClient({ redirect_uris: [] }), rejectsWith("invalid_client_metadata"));
  await assert.rejects(registerClient({ redirect_uris: [REDIRECT], grant_types: ["password"] }), rejectsWith("invalid_client_metadata"));
  await assert.rejects(registerClient({ redirect_uris: [REDIRECT], grant_types: ["refresh_token"] }), rejectsWith("invalid_client_metadata"));
  await assert.rejects(registerClient({ redirect_uris: [REDIRECT], response_types: ["token"] }), rejectsWith("invalid_client_metadata"));
});

test("autorização: cliente e retorno inválidos nunca redirecionam; o resto volta como erro", { skip: !isolated }, async () => {
  const client = await register("Claude Code (autorizar)");

  const unknown = await checkAuthorizeRequest(authorizeParams(randomUUID()), ORIGIN);
  assert.deepEqual([unknown.ok, !unknown.ok && unknown.kind], [false, "page"]);
  const notUuid = await checkAuthorizeRequest(authorizeParams("1 OR 1=1"), ORIGIN);
  assert.deepEqual([notUuid.ok, !notUuid.ok && notUuid.kind], [false, "page"]);
  const otherRedirect = await checkAuthorizeRequest(authorizeParams(client.client_id, { redirect_uri: "https://evil.example/cb" }), ORIGIN);
  assert.deepEqual([otherRedirect.ok, !otherRedirect.ok && otherRedirect.kind], [false, "page"]);

  // A porta do loopback pode mudar; o caminho, não.
  const otherPort = await checkAuthorizeRequest(authorizeParams(client.client_id, { redirect_uri: "http://localhost:61999/callback" }), ORIGIN);
  assert.ok(otherPort.ok);
  const otherPath = await checkAuthorizeRequest(authorizeParams(client.client_id, { redirect_uri: "http://localhost:51234/outro" }), ORIGIN);
  assert.ok(!otherPath.ok && otherPath.kind === "page");

  for (const [extra, error] of [
    [{ code_challenge: undefined }, "invalid_request"],
    [{ code_challenge_method: "plain" }, "invalid_request"],
    [{ code_challenge: "curto" }, "invalid_request"],
    [{ response_type: "token" }, "unsupported_response_type"],
    [{ scope: "admin" }, "invalid_scope"],
    [{ scope: "leitura admin" }, "invalid_scope"],
    [{ resource: "https://outro.example/api/mcp" }, "invalid_target"],
  ] as const) {
    const check = await checkAuthorizeRequest(authorizeParams(client.client_id, extra), ORIGIN);
    assert.ok(!check.ok && check.kind === "redirect" && check.error === error, JSON.stringify(extra));
  }
});

test("código: PKCE errado queima o código; certo troca uma vez; o token só serve a este MCP", { skip: !isolated }, async () => {
  const client = await register("Claude Code (código)");
  const check = await checkAuthorizeRequest(authorizeParams(client.client_id), ORIGIN);
  assert.ok(check.ok);
  const issue = async () => new URL(await issueAuthorizationCode(alice, check.request, ORIGIN));
  const exchange = (code: string, verifier = VERIFIER, extra: Record<string, string> = {}) =>
    exchangeAuthorizationCode(
      { grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id, redirect_uri: REDIRECT, ...extra },
      ORIGIN,
    );

  const back = await issue();
  assert.equal(back.searchParams.get("state"), "abc");
  assert.equal(back.searchParams.get("iss"), ORIGIN);
  const wrong = back.searchParams.get("code")!;
  await assert.rejects(exchange(wrong, `${VERIFIER}x`), rejectsWith("invalid_grant"));
  await assert.rejects(exchange(wrong), rejectsWith("invalid_grant"), "o código errado já foi consumido");

  const otherClient = (await issue()).searchParams.get("code")!;
  await assert.rejects(
    exchangeAuthorizationCode({ grant_type: "authorization_code", code: otherClient, code_verifier: VERIFIER, client_id: randomUUID(), redirect_uri: REDIRECT }, ORIGIN),
    rejectsWith("invalid_grant"),
  );
  const wrongRedirect = (await issue()).searchParams.get("code")!;
  await assert.rejects(exchange(wrongRedirect, VERIFIER, { redirect_uri: "http://localhost:1/x" }), rejectsWith("invalid_grant"));
  const wrongResource = (await issue()).searchParams.get("code")!;
  await assert.rejects(exchange(wrongResource, VERIFIER, { resource: "https://outro.example/api/mcp" }), rejectsWith("invalid_grant"));

  const good = (await issue()).searchParams.get("code")!;
  const tokens = await exchange(good);
  assert.equal(tokens.token_type, "Bearer");
  assert.equal(tokens.scope, "leitura");
  assert.equal(tokens.expires_in, 3600);
  await assert.rejects(exchange(good), rejectsWith("invalid_grant"), "código de uso único");

  const principal = await authenticateBearer(bearer(tokens), ORIGIN);
  assert.equal(principal?.userId, alice);
  assert.equal(principal?.clientName, "Claude Code (código)");
  assert.equal(await authenticateBearer(bearer(tokens), "http://localhost:3999"), null, "outro host = outro recurso");
  assert.equal(await authenticateBearer(null, ORIGIN), null);
  assert.equal(await authenticateBearer("Bearer pfa_inventado", ORIGIN), null);
  assert.equal(await authenticateBearer(tokens.access_token, ORIGIN), null, "sem o esquema Bearer");
});

test("o banco guarda só o hash dos segredos", { skip: !isolated }, async () => {
  const { tokens } = await connect(alice, "Claude Code (hash)");
  const row = await prisma.mcpConnection.findFirstOrThrow({ where: { accessTokenHash: createHash("sha256").update(tokens.access_token).digest("hex") } });
  assert.equal(row.refreshTokenHash, createHash("sha256").update(tokens.refresh_token).digest("hex"));
  const dump = JSON.stringify(await prisma.mcpConnection.findMany()) + JSON.stringify(await prisma.mcpAuthorizationCode.findMany());
  assert.ok(!dump.includes(tokens.access_token) && !dump.includes(tokens.refresh_token));
  assert.ok(!dump.includes("pfa_") && !dump.includes("pfr_") && !dump.includes("pfc_"));
});

test("renovação: gira os tokens; reapresentar a antiga revoga a conexão toda", { skip: !isolated }, async () => {
  const { client, tokens } = await connect(alice, "Claude Code (renovar)");
  const refresh = (token: string) =>
    refreshTokens({ grant_type: "refresh_token", refresh_token: token, client_id: client.client_id }, ORIGIN);

  const next = await refresh(tokens.refresh_token);
  assert.notEqual(next.access_token, tokens.access_token);
  assert.equal(await authenticateBearer(bearer(tokens), ORIGIN), null, "o acesso antigo morreu");
  assert.ok(await authenticateBearer(bearer(next), ORIGIN));

  // Outro cliente não renova o token alheio.
  await assert.rejects(refreshTokens({ grant_type: "refresh_token", refresh_token: next.refresh_token, client_id: randomUUID() }, ORIGIN), rejectsWith("invalid_grant"));

  await assert.rejects(refresh(tokens.refresh_token), rejectsWith("invalid_grant"), "renovação já usada");
  assert.equal(await authenticateBearer(bearer(next), ORIGIN), null, "o reuso derrubou a conexão");
  await assert.rejects(refresh(next.refresh_token), rejectsWith("invalid_grant"));
});

test("achado da revisão: reusar uma renovação antiga, de qualquer geração, revoga a família", { skip: !isolated }, async () => {
  const { client, tokens: r0 } = await connect(alice, "Claude Code (gerações)");
  const refresh = (token: string) =>
    refreshTokens({ grant_type: "refresh_token", refresh_token: token, client_id: client.client_id }, ORIGIN);

  // Quem roubou R0 renova antes do dono e gira de novo: R0 deixa de ser "a anterior".
  const r1 = await refresh(r0.refresh_token);
  const r2 = await refresh(r1.refresh_token);
  const r3 = await refresh(r2.refresh_token);
  assert.ok(await authenticateBearer(bearer(r3), ORIGIN));
  await assert.rejects(refresh(r0.refresh_token), rejectsWith("invalid_grant"));
  assert.equal(await authenticateBearer(bearer(r3), ORIGIN), null, "reusar R0, três gerações atrás, derrubou a família");
  await assert.rejects(refresh(r3.refresh_token), rejectsWith("invalid_grant"));
});

test("achado da revisão: duas renovações simultâneas com o mesmo token não deixam ninguém conectado", { skip: !isolated }, async () => {
  const { client, tokens } = await connect(alice, "Claude Code (simultâneas)");
  const results = await Promise.allSettled(
    Array.from({ length: 2 }, () =>
      refreshTokens({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }, ORIGIN),
    ),
  );

  assert.ok(results.some((result) => result.status === "rejected"), "no máximo uma renovação vence");
  for (const result of results) {
    if (result.status === "fulfilled") {
      assert.equal(await authenticateBearer(bearer(result.value), ORIGIN), null, "o token do vencedor também morreu: houve reuso");
      await assert.rejects(
        refreshTokens({ grant_type: "refresh_token", refresh_token: result.value.refresh_token, client_id: client.client_id }, ORIGIN),
        rejectsWith("invalid_grant"),
      );
    }
  }
  assert.equal(await authenticateBearer(bearer(tokens), ORIGIN), null);
});

test("revogação: pelo token, pela Configuração; só a conta dona desconecta", { skip: !isolated }, async () => {
  const { client, tokens } = await connect(alice, "Claude Code (revogar)");
  assert.ok(await authenticateBearer(bearer(tokens), ORIGIN));
  await revokeByToken("pfa_nao_existe", undefined);
  await revokeByToken(tokens.access_token, randomUUID());
  assert.ok(await authenticateBearer(bearer(tokens), ORIGIN), "cliente errado não revoga");
  await revokeByToken(tokens.refresh_token, client.client_id);
  assert.equal(await authenticateBearer(bearer(tokens), ORIGIN), null);

  const second = await connect(alice, "Claude Code (desconectar)");
  const listed = await listConnections(alice);
  const mine = listed.find((connection) => connection.clientName === "Claude Code (desconectar)");
  assert.ok(mine);
  assert.ok(!listed.some((connection) => connection.clientName === "Claude Code (revogar)"));
  assert.equal((await listConnections(bob)).length, 0);
  assert.equal(await revokeConnection(bob, mine.id), false, "outra conta não desconecta");
  assert.ok(await authenticateBearer(bearer(second.tokens), ORIGIN));
  assert.equal(await revokeConnection(alice, mine.id), true);
  assert.equal(await authenticateBearer(bearer(second.tokens), ORIGIN), null);
});

test("trocar a senha derruba todas as conexões da conta, e só as dela", { skip: !isolated }, async () => {
  const one = await connect(alice, "Claude Code (todas 1)");
  const two = await connect(alice, "Claude Code (todas 2)");
  const others = await connect(bob, "Claude Code (do Bob)");
  assert.ok(await revokeAllConnections(alice) >= 2);
  assert.equal(await authenticateBearer(bearer(one.tokens), ORIGIN), null);
  assert.equal(await authenticateBearer(bearer(two.tokens), ORIGIN), null);
  assert.ok(await authenticateBearer(bearer(others.tokens), ORIGIN), "a conta do Bob segue conectada");
  await assert.rejects(
    refreshTokens({ grant_type: "refresh_token", refresh_token: one.tokens.refresh_token, client_id: one.client.client_id }, ORIGIN),
    rejectsWith("invalid_grant"),
  );
});

// Spec 134: o ChatGPT de ponta a ponta na camada de aplicação (o HTTP está no e2e).
test("ChatGPT: registro com grants extras, autorização com offline_access, token, ferramentas e renovação", { skip: !isolated }, async () => {
  const redirect = "https://chatgpt.com/connector/oauth/teste-integracao";
  const client = await registerClient({
    client_name: "ChatGPT (integração)",
    redirect_uris: [redirect],
    grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
    response_types: ["code"],
    token_endpoint_auth_method: "private_key_jwt",
  });
  cleanupClients.push(client.client_id);
  assert.equal(client.token_endpoint_auth_method, "none");
  assert.deepEqual(client.grant_types, ["authorization_code", "refresh_token"]);
  assert.deepEqual(client.redirect_uris, [redirect]);

  // O PKCE continua obrigatório e o retorno é o registrado, exato.
  const params = authorizeParams(client.client_id, { redirect_uri: redirect, scope: "leitura escrita offline_access" });
  const noPkce = await checkAuthorizeRequest({ ...params, code_challenge: undefined }, ORIGIN);
  assert.ok(!noPkce.ok && noPkce.kind === "redirect" && noPkce.error === "invalid_request");
  const otherId = await checkAuthorizeRequest({ ...params, redirect_uri: "https://chatgpt.com/connector/oauth/outro" }, ORIGIN);
  assert.ok(!otherId.ok && otherId.kind === "page");

  // offline_access sozinho ou junto da leitura não oferece escrita.
  for (const scope of ["offline_access", "leitura offline_access"]) {
    const narrow = await checkAuthorizeRequest({ ...params, scope }, ORIGIN);
    assert.ok(narrow.ok);
    assert.equal(narrow.request.scope, "leitura", scope);
  }

  const check = await checkAuthorizeRequest(params, ORIGIN);
  assert.ok(check.ok);
  assert.equal(check.request.scope, "leitura escrita");
  const back = new URL(await issueAuthorizationCode(alice, check.request, ORIGIN, true));
  assert.equal(back.origin + back.pathname, redirect);
  assert.equal(back.searchParams.get("iss"), ORIGIN);
  const tokens = await exchangeAuthorizationCode(
    {
      grant_type: "authorization_code",
      code: back.searchParams.get("code")!,
      code_verifier: VERIFIER,
      client_id: client.client_id,
      redirect_uri: redirect,
      resource: `${ORIGIN}/api/mcp`,
    },
    ORIGIN,
  );
  assert.equal(tokens.scope, "leitura escrita", "offline_access não entra no escopo emitido");

  const principal = await authenticateBearer(bearer(tokens), ORIGIN);
  assert.ok(principal);
  const send = async (method: string, sent?: unknown) =>
    ((await handleRpcBody({ jsonrpc: "2.0", id: 1, method, params: sent }, principal)) as { body: { result: Record<string, unknown> } }).body.result;
  assert.equal((await send("initialize", { protocolVersion: "2025-11-25" })).protocolVersion, "2025-06-18");

  type Listed = { name: string; annotations: { readOnlyHint: boolean }; securitySchemes: unknown; _meta: { securitySchemes: unknown } };
  const tools = (await send("tools/list")).tools as Listed[];
  assert.ok(tools.some((tool) => tool.name === "consultar_tabela") && tools.some((tool) => tool.name === "virar_mes"));
  for (const tool of tools) {
    const expected = [{ type: "oauth2", scopes: [tool.annotations.readOnlyHint ? "leitura" : "escrita"] }];
    assert.deepEqual(tool.securitySchemes, expected, tool.name);
    assert.deepEqual(tool._meta.securitySchemes, expected, tool.name);
  }

  const result = (await send("tools/call", { name: "consultar_tabela", arguments: { tabela: "institutions", colunas: ["name"] } })) as {
    content: { text: string }[];
  };
  assert.equal(JSON.parse(result.content[0].text).total, 2);

  const next = await refreshTokens(
    { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id, resource: `${ORIGIN}/api/mcp` },
    ORIGIN,
  );
  assert.equal(next.scope, "leitura escrita");
  assert.ok(await authenticateBearer(bearer(next), ORIGIN));
});

// --- Ferramentas -------------------------------------------------------------------

function principalOf(userId: string): McpPrincipal {
  return { connectionId: randomUUID(), userId, clientId: randomUUID(), clientName: "teste", scope: "leitura" };
}

async function rpc(userId: string, method: string, params?: unknown, id = 1) {
  const outcome = await handleRpcBody({ jsonrpc: "2.0", id, method, params }, principalOf(userId));
  assert.equal(outcome.status, 200);
  return (outcome as { body: { result?: { content?: { text: string }[]; isError?: boolean }; error?: { code: number } } }).body;
}

async function call(userId: string, name: string, args: unknown) {
  const body = await rpc(userId, "tools/call", { name, arguments: args });
  const result = body.result!;
  return { isError: result.isError === true, text: result.content![0].text, data: result.isError ? null : JSON.parse(result.content![0].text) };
}

test("protocolo: initialize, ping, lista de ferramentas só de leitura, erros e notificações", { skip: !isolated }, async () => {
  const init = (await rpc(alice, "initialize", { protocolVersion: "2025-03-26" })) as { result: { protocolVersion: string; capabilities: object; instructions: string } };
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.deepEqual(Object.keys(init.result.capabilities), ["tools"]);
  assert.match(init.result.instructions, /SOMENTE LEITURA/);
  assert.deepEqual((await rpc(alice, "ping")).result, {});

  const list = (await rpc(alice, "tools/list")) as unknown as { result: { tools: { name: string; annotations: { readOnlyHint: boolean }; inputSchema: Record<string, unknown> }[] } };
  assert.deepEqual(list.result.tools.map((tool) => tool.name), [
    "listar_tabelas",
    "consultar_tabela",
    "agregar_tabela",
    "visao_geral_investimentos",
    "alocacao_vs_metas",
    "resumo_previdencia",
    "projecao_patrimonio",
    "resumo_remedios",
    "resumo_dieta",
    "detalhe_dieta",
    "resumo_treinos",
    "detalhe_posicao",
    "listar_titulos_tesouro",
    "resumo_renda",
    "resumo_horas_extras",
    "calcular_clt_pj",
    "calcular_dieta",
    "resumo_recuperacao",
  ]);
  for (const tool of list.result.tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.inputSchema.type, "object");
    assert.ok(!("$schema" in tool.inputSchema));
  }

  assert.equal((await rpc(alice, "tools/call", { name: "apagar_tudo", arguments: {} })).error?.code, -32602);
  assert.equal((await rpc(alice, "resources/list")).error?.code, -32601);
  assert.deepEqual(await handleRpcBody({ jsonrpc: "2.0", method: "notifications/initialized" }, principalOf(alice)), { status: 202 });

  const batch = await handleRpcBody([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "ping" }], principalOf(alice));
  assert.equal(batch.status, 200);
  assert.equal(Array.isArray((batch as { body: unknown }).body) && (batch as { body: unknown[] }).body.length, 2);
  assert.equal(((await handleRpcBody([], principalOf(alice))) as { body: { error: { code: number } } }).body.error.code, -32600);
  assert.equal(((await handleRpcBody("lixo", principalOf(alice))) as { body: { error: { code: number } } }).body.error.code, -32600);
});

test("cada conta enxerga só as próprias linhas e as áreas que tem", { skip: !isolated }, async () => {
  const names = async (userId: string) => {
    const result = await call(userId, "consultar_tabela", { tabela: "institutions", colunas: ["name"], ordem: [{ coluna: "name" }] });
    return result.data.linhas.map((row: { name: string }) => row.name);
  };
  assert.deepEqual(await names(alice), ["Banco A1", "Banco A2"]);
  assert.deepEqual(await names(bob), ["Banco do Bob"]);

  const tablesOf = async (userId: string) => (await call(userId, "listar_tabelas", {})).data.tabelas.map((table: { tabela: string }) => table.tabela);
  const aliceTables = await tablesOf(alice);
  const bobTables = await tablesOf(bob);
  assert.ok(aliceTables.includes("family_contacts") && aliceTables.includes("institutions"));
  assert.ok(!aliceTables.includes("income_months"), "Alice não tem Recebimentos");
  assert.ok(!bobTables.includes("family_contacts") && !bobTables.includes("income_months"));
  assert.ok(bobTables.includes("positions"));

  const listing = (await call(alice, "listar_tabelas", {})).data;
  assert.equal(listing.tabelas.find((table: { tabela: string }) => table.tabela === "institutions").linhas, 2);
  assert.deepEqual(listing.areas.map((area: { id: string }) => area.id), ["investimentos", "mercado", "gastos_familiares"]);

  // Sem a concessão, nem pelo nome direto; e o que nunca é exposto não existe para ninguém.
  assert.equal((await call(bob, "consultar_tabela", { tabela: "family_contacts" })).isError, true);
  assert.equal((await call(alice, "consultar_tabela", { tabela: "income_months" })).isError, true);
  for (const secret of ["users", "sessions", "auth_accounts", "verifications", "module_grants", "mcp_connections", "mcp_clients", "quote_symbols"]) {
    const result = await call(alice, "consultar_tabela", { tabela: secret });
    assert.equal(result.isError, true, secret);
  }
  assert.equal((await call(alice, "consultar_tabela", { tabela: "Institution" })).isError, false, "o nome do modelo também serve");

  const family = (await call(alice, "consultar_tabela", { tabela: "family_contacts" })).data;
  assert.equal(family.total, 1);
  assert.equal(family.linhas[0].name, "Maria");
  assert.ok(!("userId" in family.linhas[0]));
});

test("filtros não escapam do escopo do usuário", { skip: !isolated }, async () => {
  assert.equal((await call(alice, "consultar_tabela", { tabela: "institutions", filtros: [{ coluna: "userId", operador: "igual", valor: bob }] })).isError, true);
  const byName = await call(alice, "consultar_tabela", { tabela: "institutions", filtros: [{ coluna: "name", operador: "igual", valor: "Banco do Bob" }] });
  assert.equal(byName.data.total, 0, "o nome é do Bob: a Alice não o alcança nem filtrando por ele");
  const contains = await call(bob, "consultar_tabela", { tabela: "institutions", filtros: [{ coluna: "name", operador: "contem", valor: "banco" }] });
  assert.equal(contains.data.total, 1);
  assert.ok(!JSON.stringify(contains.data).includes("Banco A1"));
});

test("paginação, agregações e validação dos argumentos", { skip: !isolated }, async () => {
  const page1 = (await call(alice, "consultar_tabela", { tabela: "institutions", colunas: ["name"], ordem: [{ coluna: "name" }], limite: 1 })).data;
  assert.deepEqual([page1.quantidade, page1.total, page1.proximo_deslocamento, page1.linhas[0].name], [1, 2, 1, "Banco A1"]);
  const page2 = (await call(alice, "consultar_tabela", { tabela: "institutions", colunas: ["name"], ordem: [{ coluna: "name" }], limite: 1, deslocamento: 1 })).data;
  assert.deepEqual([page2.proximo_deslocamento, page2.linhas[0].name], [null, "Banco A2"]);

  const count = (await call(alice, "agregar_tabela", { tabela: "institutions" })).data;
  assert.deepEqual(count.grupos, [{ contagem: 2 }]);
  assert.deepEqual((await call(bob, "agregar_tabela", { tabela: "institutions" })).data.grupos, [{ contagem: 1 }]);
  const grouped = (await call(alice, "agregar_tabela", { tabela: "institutions", agrupar_por: ["name"], metricas: [{ funcao: "contagem" }] })).data;
  assert.deepEqual(grouped.grupos, [{ name: "Banco A1", contagem: 1 }, { name: "Banco A2", contagem: 1 }]);

  assert.equal((await call(alice, "consultar_tabela", { tabela: "institutions", limite: 201 })).isError, true);
  assert.equal((await call(alice, "consultar_tabela", { tabela: "institutions", limite: 0 })).isError, true);
  assert.equal((await call(alice, "consultar_tabela", {})).isError, true);
  assert.equal((await call(alice, "consultar_tabela", { tabela: "institutions", colunas: ["inexistente"] })).isError, true);
  assert.equal((await call(alice, "agregar_tabela", { tabela: "institutions", metricas: [{ funcao: "soma", coluna: "name" }] })).isError, true);
  const nullRequired = await call(alice, "consultar_tabela", { tabela: "institutions", filtros: [{ coluna: "name", operador: "nulo" }] });
  assert.equal(nullRequired.isError, true, "nulo numa coluna obrigatória é pedido inválido, não erro do servidor");
  assert.doesNotMatch(nullRequired.text, /prisma|invocation/i);
});

test("cotações: só os símbolos dos ativos do usuário (e o dólar)", { skip: !isolated }, async () => {
  // O dólar é visível a todos (catálogo) e a tabela de cotações é compartilhada: num schema com cotações
  // carregadas (a carteira de demonstração, por exemplo) há linhas de USD. O teste separa o dólar do resto,
  // em vez de supor que ele não existe.
  const notDollar = [{ coluna: "symbol", operador: "diferente", valor: "USD" }];
  const dollar = [{ coluna: "symbol", operador: "igual", valor: "USD" }];
  const quotes = async (user: string, filtros: unknown[]) =>
    (await call(user, "consultar_tabela", { tabela: "market_quotes", colunas: ["symbol", "valueBrl"], filtros })).data;

  const alicesQuotes = await quotes(alice, notDollar);
  assert.deepEqual(alicesQuotes.linhas, [{ symbol: "AAA", valueBrl: "10.5" }]);
  assert.equal((await quotes(bob, notDollar)).total, 0, "o símbolo de outro usuário (ZZZ-DE-OUTRO) não aparece");

  const dollarRows = (await quotes(alice, dollar)).total;
  assert.equal((await quotes(bob, dollar)).total, dollarRows, "o dólar é o mesmo para todos");
  const listed = (await call(alice, "listar_tabelas", {})).data.tabelas.find(
    (table: { tabela: string }) => table.tabela === "market_quotes",
  );
  assert.equal(listed.linhas, 1 + dollarRows);

  const sum = (
    await call(alice, "agregar_tabela", {
      tabela: "market_quotes",
      filtros: notDollar,
      metricas: [{ funcao: "soma", coluna: "valueBrl" }],
    })
  ).data;
  assert.deepEqual(sum.grupos, [{ soma_valueBrl: "10.5" }], "decimais voltam como texto, sem perda");
});

test("visão geral e alocação sem competências respondem sem erro", { skip: !isolated }, async () => {
  for (const tool of ["visao_geral_investimentos", "alocacao_vs_metas"]) {
    const result = await call(bob, tool, {});
    assert.equal(result.isError, false, tool);
    assert.match(result.data.mensagem, /competências/);
  }
  assert.equal((await call(bob, "visao_geral_investimentos", { mes: "2026-13-01" })).isError, true);
});

test("nada foi gravado pelas chamadas de leitura", { skip: !isolated }, async () => {
  assert.equal(await prisma.institution.count({ where: { userId: { in: [alice, bob] } } }), 3);
  assert.equal(await prisma.familyContact.count({ where: { userId: alice } }), 1);
});
