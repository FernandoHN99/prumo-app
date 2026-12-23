import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

import { expect, type APIRequestContext, type Page } from "@playwright/test";

// Peças comuns dos cenários do MCP (specs 109 e 111): conta de teste, OAuth com PKCE, consentimento e chamadas
// JSON-RPC. Rodam no servidor `mcp-teste` (porta 3140, schema `teste`); nada toca nos dados reais.

export const SCHEMA = process.env.E2E_MCP_SCHEMA;
export const PASSWORD = "senha-de-teste-mcp-1";
export const CALLBACK = "http://localhost:51234/callback";

export function schemaUrl() {
  return execFileSync("pnpm", ["--silent", "db:test-schema", "url", SCHEMA ?? ""], { encoding: "utf8" }).trim();
}

export function createAccount(email: string) {
  execFileSync("pnpm", ["--silent", "auth:user", "create", email, "Maria", "Teste"], {
    env: { ...process.env, DATABASE_URL: schemaUrl(), AUTH_USER_PASSWORD: PASSWORD },
    stdio: "pipe",
  });
}

export const uniqueEmail = () => `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@exemplo.test`;

export function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export async function registerClient(request: APIRequestContext, name: string) {
  const response = await request.post("/api/oauth/register", {
    data: { client_name: name, redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { client_id: string }).client_id;
}

export function authorizeUrl(baseURL: string, clientId: string, challenge: string, extra: Record<string, string> = {}) {
  const url = new URL("/autorizar", baseURL);
  const params = {
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "estado-de-teste",
    scope: "leitura",
    resource: new URL("/api/mcp", baseURL).toString(),
    ...extra,
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

export async function signIn(page: Page, email: string) {
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

/** Captura o retorno para o "computador local" (o Claude Code sobe um servidor ali). */
export async function captureCallback(page: Page) {
  const captured: string[] = [];
  await page.route("http://localhost:51234/**", (route) => {
    captured.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" });
  });
  return captured;
}

export async function mcp(request: APIRequestContext, token: string, method: string, params?: unknown) {
  const response = await request.post("/api/mcp", {
    headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
  return { status: response.status(), body: response.status() === 200 ? await response.json() : null, response };
}

/** Liga uma área da conta de teste pelo roteiro de suporte (spec 121); os usuários ligam as próprias na Configuração. */
export function grantArea(email: string, area: "investimentos" | "clt-pj" | "calculadora-dieta" | "gastos-familiares" | "recebimentos" | "previdencia" | "saude" | "dieta" | "treinos" | "recuperacao") {
  execFileSync("pnpm", ["--silent", "auth:access", "grant", email, area], {
    env: { ...process.env, DATABASE_URL: schemaUrl() },
    stdio: "pipe",
  });
}
