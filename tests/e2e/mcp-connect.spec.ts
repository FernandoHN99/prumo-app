import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

import { expect, test } from "@playwright/test";

import { SIGNED_OUT } from "./support/auth";
import {
  authorizeUrl,
  CALLBACK,
  captureCallback,
  createAccount,
  mcp,
  pkce,
  registerClient,
  SCHEMA,
  schemaUrl,
  signIn,
  uniqueEmail,
} from "./support/mcp";

// Specs 109 e 111: conectar o Claude ao app pelo MCP (OAuth com consentimento e escopo de escrita). Roda no servidor
// `mcp-teste` (porta 3140, schema `teste`): nenhum dado real é lido ou mudado. Cada
// cenário cria a própria conta (e-mail único).
//
//   pnpm db:test-schema create teste
//   (subir `mcp-teste` pelo .claude/launch.json)
//   E2E_MCP_SCHEMA=teste E2E_BASE_URL=http://localhost:3140 \
//     pnpm exec playwright test tests/e2e/mcp-connect.spec.ts --no-deps \
//     --project=desktop-chrome --project=mobile-chrome --project=mobile-safari
//
// Sem E2E_MCP_SCHEMA os cenários são pulados: criar a conta mexe no banco.

test.skip(!SCHEMA, "Defina E2E_MCP_SCHEMA (schema de teste) para rodar o fluxo do MCP.");
test.use({ storageState: SIGNED_OUT });

function seedInstitution(email: string, name: string) {
  execFileSync("pnpm", ["--silent", "exec", "tsx", "tests/support/mcp-test-data.ts", "institution", email, name], {
    env: { ...process.env, DATABASE_URL: schemaUrl() },
    stdio: "pipe",
  });
}

test("descoberta: 401 aponta os metadados, que apontam a autorização com PKCE S256", async ({ request, baseURL }) => {
  const unauthorized = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "ping" } });
  expect(unauthorized.status()).toBe(401);
  const challenge = unauthorized.headers()["www-authenticate"];
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
  expect(metadataUrl).toBe(new URL("/.well-known/oauth-protected-resource/api/mcp", baseURL).toString());

  const resource = await (await request.get(metadataUrl!)).json();
  expect(resource.resource).toBe(new URL("/api/mcp", baseURL).toString());
  const issuer = resource.authorization_servers[0] as string;

  const server = await (await request.get(`${issuer}/.well-known/oauth-authorization-server`)).json();
  expect(server.code_challenge_methods_supported).toEqual(["S256"]);
  expect(server.authorization_endpoint).toBe(new URL("/autorizar", baseURL).toString());
  expect(server.registration_endpoint).toBeTruthy();
  expect(server.token_endpoint_auth_methods_supported).toEqual(["none"]);
  expect(server.scopes_supported).toEqual(["leitura", "escrita", "offline_access"]);
  expect(resource.scopes_supported).toEqual(["leitura", "escrita"]);

  expect((await request.get("/api/mcp")).status()).toBe(405);
  const evil = await request.post("/api/oauth/register", { data: { client_name: "x", redirect_uris: ["https://evil.example/cb"] } });
  expect(evil.status()).toBe(400);
  expect((await evil.json()).error).toBe("invalid_redirect_uri");
});

test("conectar: login, consentimento, token, ferramentas e desconectar na Configuração", async ({ page, request, baseURL }, testInfo) => {
  const email = uniqueEmail();
  createAccount(email);
  seedInstitution(email, "Banco do Teste MCP");
  const clientId = await registerClient(request, "Claude Code (e2e)");
  const { verifier, challenge } = pkce();
  const callbacks = await captureCallback(page);

  // Sem sessão, o consentimento leva ao login e volta para o mesmo pedido.
  await page.goto(authorizeUrl(baseURL!, clientId, challenge));
  await expect(page).toHaveURL(/\/entrar\?para=/);
  await signIn(page, email);

  await expect(page.getByRole("heading", { name: "Autorizar acesso" })).toBeVisible();
  await expect(page.getByText("Claude Code (e2e)")).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText("Somente leitura")).toBeVisible();
  await expect(page.getByText("Investimentos", { exact: true })).toBeVisible();
  await expect(page.getByText("Gastos familiares")).toHaveCount(0);
  await expect(page.getByText("localhost:51234")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("consentimento.png"), fullPage: true });

  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect.poll(() => callbacks.length).toBe(1);
  const back = new URL(callbacks[0]);
  expect(back.searchParams.get("state")).toBe("estado-de-teste");
  expect(back.searchParams.get("iss")).toBe(new URL(baseURL!).origin);
  const code = back.searchParams.get("code")!;
  expect(code).toMatch(/^pfc_/);

  // PKCE: o verificador errado não troca o código (e o queima); o certo troca, uma só vez.
  const form = (extra: Record<string, string>) => ({
    form: { grant_type: "authorization_code", client_id: clientId, redirect_uri: CALLBACK, ...extra },
  });
  const wrong = await request.post("/api/oauth/token", form({ code, code_verifier: randomBytes(32).toString("base64url") }));
  expect(wrong.status()).toBe(400);
  expect((await wrong.json()).error).toBe("invalid_grant");
  expect((await request.post("/api/oauth/token", form({ code, code_verifier: verifier }))).status()).toBe(400);

  // Segundo pedido (a sessão já existe, então vai direto ao consentimento).
  const second = pkce();
  await page.goto(authorizeUrl(baseURL!, clientId, second.challenge));
  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect.poll(() => callbacks.length).toBe(2);
  const tokenResponse = await request.post(
    "/api/oauth/token",
    form({ code: new URL(callbacks[1]).searchParams.get("code")!, code_verifier: second.verifier, resource: new URL("/api/mcp", baseURL!).toString() }),
  );
  expect(tokenResponse.status()).toBe(200);
  expect(tokenResponse.headers()["cache-control"]).toBe("no-store");
  const tokens = (await tokenResponse.json()) as { access_token: string; refresh_token: string; token_type: string; scope: string };
  expect(tokens.token_type).toBe("Bearer");

  // O MCP responde com os dados da conta que autorizou.
  const init = await mcp(request, tokens.access_token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } });
  expect(init.body.result.serverInfo.name).toBe("prumo");
  const list = await mcp(request, tokens.access_token, "tools/list");
  expect(list.body.result.tools.map((tool: { name: string }) => tool.name)).toContain("consultar_tabela");
  const rows = await mcp(request, tokens.access_token, "tools/call", {
    name: "consultar_tabela",
    arguments: { tabela: "institutions", colunas: ["name"] },
  });
  expect(JSON.parse(rows.body.result.content[0].text).linhas).toEqual([{ name: "Banco do Teste MCP" }]);

  // Aparece em Configuração, só com o endereço do MCP; "Desconectar" revoga na hora.
  await page.goto("/configuracao");
  await expect(page.getByRole("heading", { name: "Conexões com assistentes" })).toBeVisible();
  await expect(page.getByText(new URL("/api/mcp", baseURL!).toString(), { exact: true })).toBeVisible();
  await expect(page.getByText("claude mcp add")).toHaveCount(0);
  await expect(page.getByText("Claude Code (e2e)")).toBeVisible();
  await page.getByRole("heading", { name: "Conexões com assistentes" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("configuracao.png"), fullPage: true });

  await page.getByRole("button", { name: "Desconectar" }).click();
  await expect(page.getByText("Nenhuma conexão ativa.")).toBeVisible();
  const afterRevoke = await mcp(request, tokens.access_token, "ping");
  expect(afterRevoke.status).toBe(401);
  expect(afterRevoke.response.headers()["www-authenticate"]).toContain('error="invalid_token"');
  const refreshed = await request.post("/api/oauth/token", {
    form: { grant_type: "refresh_token", client_id: clientId, refresh_token: tokens.refresh_token },
  });
  expect(refreshed.status()).toBe(400);
});

test("escrita (spec 111): a caixa de permitir alterar decide o escopo da conexão", async ({ page, request, baseURL }, testInfo) => {
  const email = uniqueEmail();
  createAccount(email);
  seedInstitution(email, "Banco da Escrita MCP");
  const clientId = await registerClient(request, "Claude Code (escrita)");
  const callbacks = await captureCallback(page);
  const form = (code: string, verifier: string) => ({
    form: { grant_type: "authorization_code", client_id: clientId, redirect_uri: CALLBACK, code, code_verifier: verifier },
  });
  const checkbox = () => page.getByRole("checkbox", { name: /Permitir que o assistente também altere meus dados/ });
  const toolNames = async (token: string) =>
    ((await mcp(request, token, "tools/list")).body.result.tools as { name: string }[]).map((tool) => tool.name);

  // O cliente pediu leitura e escrita: a caixa vem marcada, mas o usuário a desmarca → só leitura.
  const first = pkce();
  await page.goto(authorizeUrl(baseURL!, clientId, first.challenge, { scope: "leitura escrita" }));
  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Autorizar acesso" })).toBeVisible();
  await expect(checkbox()).toBeChecked();
  await expect(page.getByText("Somente leitura")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("consentimento-escrita.png"), fullPage: true });
  await checkbox().uncheck();
  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect.poll(() => callbacks.length).toBe(1);
  const readOnly = (await (await request.post("/api/oauth/token", form(new URL(callbacks[0]).searchParams.get("code")!, first.verifier))).json()) as {
    access_token: string;
    scope: string;
  };
  expect(readOnly.scope).toBe("leitura");
  const readOnlyTools = await toolNames(readOnly.access_token);
  expect(readOnlyTools).toContain("consultar_tabela");
  expect(readOnlyTools).not.toContain("incluir_posicao");
  const refused = await mcp(request, readOnly.access_token, "tools/call", { name: "virar_mes", arguments: {} });
  expect(refused.body.result.isError).toBe(true);
  expect(refused.body.result.content[0].text).toContain("só tem permissão de leitura");

  // Sem `scope` no pedido a tela oferece a escrita desmarcada; marcando, a conexão ganha as ferramentas de gravação.
  const second = pkce();
  await page.goto(authorizeUrl(baseURL!, clientId, second.challenge, { scope: "" }));
  await expect(checkbox()).not.toBeChecked();
  await checkbox().check();
  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect.poll(() => callbacks.length).toBe(2);
  const writable = (await (await request.post("/api/oauth/token", form(new URL(callbacks[1]).searchParams.get("code")!, second.verifier))).json()) as {
    access_token: string;
    scope: string;
  };
  expect(writable.scope).toBe("leitura escrita");
  const writeTools = await toolNames(writable.access_token);
  expect(writeTools).toEqual(expect.arrayContaining(["consultar_tabela", "incluir_posicao", "registrar_movimentacao", "remover_posicao"]));
  const init = await mcp(request, writable.access_token, "initialize", { protocolVersion: "2025-06-18" });
  expect(init.body.result.instructions).toContain("DUAS ETAPAS");

  // Uma gravação de verdade pela rota do Next (a atualização das telas roda no contexto do pedido): a conta
  // nova não tem competência, e a virada de mês cria a primeira; fechar pede as duas etapas.
  const started = await mcp(request, writable.access_token, "tools/call", { name: "virar_mes", arguments: {} });
  expect(started.body.result.isError).toBeUndefined();
  const startedBody = JSON.parse(started.body.result.content[0].text);
  expect(startedBody.ok).toBe(true);
  expect(startedBody.mudancas.competencias.incluidas).toHaveLength(1);
  const monthId = startedBody.mudancas.competencias.incluidas[0].id as string;
  const closing = await mcp(request, writable.access_token, "tools/call", { name: "definir_mes_aberto", arguments: { monthId, open: false } });
  const closingBody = JSON.parse(closing.body.result.content[0].text);
  expect(closingBody.confirmacao_necessaria).toBe(true);
  expect(closingBody.nada_foi_alterado).toBe(true);
  expect(closingBody.codigo_de_confirmacao).toBeTruthy();

  // Um pedido só de leitura nem oferece a caixa.
  const third = pkce();
  await page.goto(authorizeUrl(baseURL!, clientId, third.challenge, { scope: "leitura" }));
  await expect(page.getByText("Somente leitura")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);

  // Em Configuração cada conexão mostra a permissão que recebeu.
  await page.goto("/configuracao");
  await expect(page.getByRole("heading", { name: "Conexões com assistentes" })).toBeVisible();
  await expect(page.getByText("Leitura e escrita", { exact: true })).toBeVisible();
  await expect(page.getByText("Só leitura", { exact: true })).toBeVisible();
});

// Spec 134: o caminho do ChatGPT pelo HTTP. O retorno para chatgpt.com é interceptado: nada sai do computador.
test("ChatGPT: descoberta, registro, consentimento, token, versão nova recusada, ferramentas e renovação", async ({ page, request, baseURL }, testInfo) => {
  const email = uniqueEmail();
  createAccount(email);
  seedInstitution(email, "Banco do ChatGPT");
  const redirect = "https://chatgpt.com/connector/oauth/teste-e2e";
  const resource = new URL("/api/mcp", baseURL!).toString();

  const anonymous = await request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "initialize" } });
  expect(anonymous.status()).toBe(401);
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(anonymous.headers()["www-authenticate"])![1];
  const issuer = (await (await request.get(metadataUrl)).json()).authorization_servers[0] as string;
  const server = await (await request.get(`${issuer}/.well-known/oauth-authorization-server`)).json();

  const registration = await request.post(server.registration_endpoint, {
    data: {
      client_name: "ChatGPT (e2e)",
      redirect_uris: [redirect],
      grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
      response_types: ["code"],
      token_endpoint_auth_method: "private_key_jwt",
    },
  });
  expect(registration.status()).toBe(201);
  const client = (await registration.json()) as { client_id: string; token_endpoint_auth_method: string };
  expect(client.token_endpoint_auth_method).toBe("none");

  const callbacks: string[] = [];
  await page.route("https://chatgpt.com/**", (route) => {
    callbacks.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" });
  });
  const { verifier, challenge } = pkce();
  await page.goto(authorizeUrl(baseURL!, client.client_id, challenge, { redirect_uri: redirect, scope: "leitura escrita offline_access" }));
  await signIn(page, email);
  await expect(page.getByText("ChatGPT (e2e)")).toBeVisible();
  await expect(page.getByText("chatgpt.com", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Permitir que o assistente também altere meus dados/ })).toBeChecked();
  await expect(page.locator("main")).not.toContainText("Claude");
  await page.screenshot({ path: testInfo.outputPath("consentimento-chatgpt.png"), fullPage: true });
  await page.getByRole("button", { name: "Autorizar", exact: true }).click();
  await expect.poll(() => callbacks.length).toBe(1);
  const back = new URL(callbacks[0]);
  expect(back.searchParams.get("iss")).toBe(issuer);

  const exchanged = await request.post(server.token_endpoint, {
    form: {
      grant_type: "authorization_code",
      client_id: client.client_id,
      redirect_uri: redirect,
      code: back.searchParams.get("code")!,
      code_verifier: verifier,
      resource,
    },
  });
  expect(exchanged.status()).toBe(200);
  const tokens = (await exchanged.json()) as { access_token: string; refresh_token: string; scope: string };
  expect(tokens.scope).toBe("leitura escrita");

  // Um cliente que tenta primeiro a revisão 2026-07-28 recebe 400 sem erro "moderno" e volta ao initialize.
  const modern = await request.post("/api/mcp", {
    headers: {
      authorization: `Bearer ${tokens.access_token}`,
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "server/discover",
    },
    data: { jsonrpc: "2.0", id: "d-1", method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } },
  });
  expect(modern.status()).toBe(400);
  expect((await modern.json()).error.code).toBe(-32600);

  const init = await mcp(request, tokens.access_token, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "chatgpt", version: "1" } });
  expect(init.body.result.protocolVersion).toBe("2025-06-18");
  const list = await mcp(request, tokens.access_token, "tools/list");
  const query = (list.body.result.tools as { name: string; securitySchemes: unknown; _meta: { securitySchemes: unknown } }[]).find(
    (tool) => tool.name === "consultar_tabela",
  )!;
  expect(query.securitySchemes).toEqual([{ type: "oauth2", scopes: ["leitura"] }]);
  expect(query._meta.securitySchemes).toEqual(query.securitySchemes);
  const rows = await mcp(request, tokens.access_token, "tools/call", { name: "consultar_tabela", arguments: { tabela: "institutions", colunas: ["name"] } });
  expect(JSON.parse(rows.body.result.content[0].text).linhas).toEqual([{ name: "Banco do ChatGPT" }]);

  const refreshed = await request.post(server.token_endpoint, {
    form: { grant_type: "refresh_token", client_id: client.client_id, refresh_token: tokens.refresh_token, resource },
  });
  expect(refreshed.status()).toBe(200);
  const next = (await refreshed.json()) as { access_token: string };
  expect((await mcp(request, next.access_token, "ping")).status).toBe(200);

  await page.goto("/configuracao");
  await expect(page.getByRole("heading", { name: "Conexões com assistentes" })).toBeVisible();
  await expect(page.getByText(/Cole este endereço como servidor MCP no assistente \(Claude, Claude Code, Codex, ChatGPT ou outro\)/)).toBeVisible();
  await page.getByRole("heading", { name: "Conexões com assistentes" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("configuracao-chatgpt.png"), fullPage: true });
});

test("negar devolve access_denied sem dar acesso", async ({ page, request, baseURL }) => {
  const email = uniqueEmail();
  createAccount(email);
  const clientId = await registerClient(request, "Claude Code (negar)");
  const { challenge } = pkce();
  const callbacks = await captureCallback(page);

  await page.goto(authorizeUrl(baseURL!, clientId, challenge));
  await signIn(page, email);
  await page.getByRole("button", { name: "Negar", exact: true }).click();

  await expect.poll(() => callbacks.length).toBe(1);
  const back = new URL(callbacks[0]);
  expect(back.searchParams.get("error")).toBe("access_denied");
  expect(back.searchParams.get("state")).toBe("estado-de-teste");
  expect(back.searchParams.get("code")).toBeNull();
});

test("pedido inválido mostra o erro e não redireciona; a tela não pode ser embutida", async ({ page, request, baseURL }) => {
  const email = uniqueEmail();
  createAccount(email);
  const clientId = await registerClient(request, "Claude Code (inválido)");
  const { challenge } = pkce();
  const callbacks = await captureCallback(page);

  await page.goto("/entrar");
  await signIn(page, email);
  await expect(page).toHaveURL(/\/$/);

  for (const bad of [authorizeUrl(baseURL!, "00000000-0000-4000-8000-000000000000", challenge), authorizeUrl(baseURL!, clientId, challenge, { redirect_uri: "https://evil.example/cb" })]) {
    await page.goto(bad);
    await expect(page.locator("main [role=alert]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Autorizar", exact: true })).toHaveCount(0);
  }

  // Parâmetros inválidos com cliente e retorno válidos: a página recusa, sem botão de autorizar.
  await page.goto(authorizeUrl(baseURL!, clientId, challenge, { code_challenge_method: "plain" }));
  await expect(page.locator("main [role=alert]")).toContainText("inválido");
  await expect(page.getByRole("button", { name: "Autorizar", exact: true })).toHaveCount(0);
  expect(callbacks).toHaveLength(0);

  const response = await page.request.get(authorizeUrl(baseURL!, clientId, challenge));
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});

test("o painel de conexões não faz a Configuração rolar na horizontal em telas estreitas", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chrome", "Largura conferida no desktop e no iPhone, como a spec 074.");
  const email = uniqueEmail();
  createAccount(email);

  await page.goto("/entrar");
  await signIn(page, email);
  await expect(page).toHaveURL(/\/$/);
  // No WebKit a navegação pós-login ainda pode estar em andamento (e interromper o `goto` seguinte): espera assentar.
  await page.waitForLoadState("networkidle");

  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/configuracao");
    await expect(page.getByRole("heading", { name: "Conexões com assistentes" })).toBeVisible();
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth, `${width} px: scrollWidth ${scrollWidth} > innerWidth ${innerWidth}`).toBeLessThanOrEqual(innerWidth);
  }
});
