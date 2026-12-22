import { createHash } from "node:crypto";

import { z } from "zod";

import { getPrismaClient } from "@/lib/prisma";
import { isValidCodeChallenge, verifyPkce } from "@/modules/mcp/domain/pkce";
import { isAllowedRedirectUri, redirectUriMatches } from "@/modules/mcp/domain/redirect-uris";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  addSeconds,
  AUTHORIZATION_CODE_TTL_SECONDS,
  hashSecret,
  grantedScope,
  newSecret,
  READ_SCOPE,
  REFRESH_TOKEN_TTL_SECONDS,
  resolveScope,
  scopeAllows,
  WRITE_SCOPE,
} from "@/modules/mcp/domain/tokens";
import { resourceUrl, sameResource } from "@/modules/mcp/application/origin";

// Servidor de autorização do MCP (spec 109): OAuth 2.1 com código + PKCE S256,
// clientes públicos e tokens opacos guardados só como hash. Só fala com o banco
// pelas três tabelas `mcp_*`; quem decide "este usuário autorizou" é a página
// /autorizar, sob o login do app.

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

function database() {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new OAuthError("server_error", "Banco de dados não configurado.", 503);
  }

  return prisma;
}

/** Quantas renovações já trocadas cada conexão lembra, para reconhecer o reuso de uma antiga. */
const USED_REFRESH_HISTORY = 200;
const CLIENTS_PER_HOUR = 20;
const MAX_REDIRECT_URIS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

// --- Registro dinâmico de clientes (RFC 7591) -------------------------------------

const registrationSchema = z.object({
  client_name: z.string().optional(),
  redirect_uris: z.array(z.string()).min(1).max(MAX_REDIRECT_URIS),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

function cleanName(value: string | undefined) {
  // Sem controles nem quebras de linha: o nome aparece na tela de consentimento.
  const text = (value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return text || "Cliente MCP";
}

export type RegisteredClient = {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: "none";
  client_id_issued_at: number;
};

export async function registerClient(input: unknown, env: Record<string, string | undefined> = process.env): Promise<RegisteredClient> {
  const parsed = registrationSchema.safeParse(input);

  if (!parsed.success) {
    throw new OAuthError("invalid_client_metadata", "Informe de 1 a 5 redirect_uris.");
  }

  const body = parsed.data;

  // RFC 7591, seção 3.2.1 (spec 134): o servidor pode trocar o que o cliente pediu e diz na resposta o que
  // registrou. Todo cliente fica público (`none`, com PKCE) e só com código e renovação; o que vier a mais
  // em grant_types e a preferência por outro método de autenticação são ignorados.
  if (body.grant_types && !body.grant_types.includes("authorization_code")) {
    throw new OAuthError("invalid_client_metadata", "grant_types precisa incluir authorization_code.");
  }

  if (body.response_types?.some((type) => type !== "code")) {
    throw new OAuthError("invalid_client_metadata", "response_types aceito: code.");
  }

  const invalid = body.redirect_uris.find((uri) => !isAllowedRedirectUri(uri, env));

  if (invalid) {
    throw new OAuthError("invalid_redirect_uri", "Só são aceitos retornos do Claude (claude.ai/claude.com), do ChatGPT (chatgpt.com) ou do computador local (localhost).");
  }

  const prisma = database();
  const name = cleanName(body.client_name);
  const redirectUris = [...new Set(body.redirect_uris)].sort();
  const fingerprint = createHash("sha256").update(JSON.stringify([name, redirectUris])).digest("hex");
  const existing = await prisma.mcpClient.findUnique({ where: { fingerprint } });
  let client = existing;

  if (!client) {
    await pruneExpired();
    const recent = await prisma.mcpClient.count({ where: { createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } } });

    if (recent >= CLIENTS_PER_HOUR) {
      throw new OAuthError("temporarily_unavailable", "Muitos registros na última hora. Tente mais tarde.", 429);
    }

    client = await prisma.mcpClient
      .create({ data: { name, redirectUris, fingerprint } })
      .catch(() => prisma.mcpClient.findUniqueOrThrow({ where: { fingerprint } }));
  }

  return {
    client_id: client.id,
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
  };
}

// --- Pedido de autorização --------------------------------------------------------

export type AuthorizeParams = Partial<
  Record<
    "response_type" | "client_id" | "redirect_uri" | "code_challenge" | "code_challenge_method" | "state" | "scope" | "resource",
    string
  >
>;

export type ValidAuthorizeRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  /**
   * O teto que a tela pode conceder (spec 111): "leitura" ou "leitura escrita". Sem `scope` no pedido o
   * cliente deixou a escolha ao servidor, e a tela oferece a escrita.
   */
  scope: string;
  /** A caixa de escrita já vem marcada: o cliente pediu `escrita` de forma explícita. */
  writeByDefault: boolean;
  resource: string;
};

export type AuthorizeCheck =
  | { ok: true; request: ValidAuthorizeRequest }
  /** Cliente ou endereço de retorno inválido: nunca se redireciona; mostra o erro na página. */
  | { ok: false; kind: "page"; message: string }
  /** O retorno é confiável: o erro volta ao cliente, como a RFC 6749 manda. */
  | { ok: false; kind: "redirect"; redirectUri: string; state: string | null; error: string; description: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function checkAuthorizeRequest(params: AuthorizeParams, origin: string): Promise<AuthorizeCheck> {
  const clientId = params.client_id ?? "";
  const client = UUID.test(clientId) ? await database().mcpClient.findUnique({ where: { id: clientId } }) : null;

  if (!client) {
    return { ok: false, kind: "page", message: "Aplicativo não registrado. Peça para ele se conectar de novo." };
  }

  const requestedUri = params.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : "");

  if (!requestedUri || !redirectUriMatches(client.redirectUris, requestedUri)) {
    return { ok: false, kind: "page", message: "O endereço de retorno não está entre os registrados para este aplicativo." };
  }

  const state = params.state ?? null;
  const fail = (error: string, description: string): AuthorizeCheck => ({
    ok: false,
    kind: "redirect",
    redirectUri: requestedUri,
    state,
    error,
    description,
  });

  if (params.response_type !== "code") {
    return fail("unsupported_response_type", "Só response_type=code é aceito.");
  }

  if (params.code_challenge_method !== "S256" || !params.code_challenge || !isValidCodeChallenge(params.code_challenge)) {
    return fail("invalid_request", "PKCE com code_challenge_method=S256 é obrigatório.");
  }

  const requestedScope = resolveScope(params.scope);

  if (!requestedScope) {
    return fail("invalid_scope", `Escopos aceitos: ${READ_SCOPE} e ${WRITE_SCOPE}.`);
  }

  const unspecified = (params.scope ?? "").trim() === "";
  const scope = unspecified ? `${READ_SCOPE} ${WRITE_SCOPE}` : requestedScope;

  const resource = resourceUrl(origin);

  if (params.resource && !sameResource(params.resource, resource)) {
    return fail("invalid_target", "O resource não é o endereço deste servidor MCP.");
  }

  return {
    ok: true,
    request: {
      clientId: client.id,
      clientName: client.name,
      redirectUri: requestedUri,
      codeChallenge: params.code_challenge,
      state,
      scope,
      writeByDefault: !unspecified && scopeAllows(requestedScope, WRITE_SCOPE),
      resource,
    },
  };
}

function returnUrl(redirectUri: string, params: Record<string, string | null>) {
  const url = new URL(redirectUri);

  for (const [key, value] of Object.entries(params)) {
    if (value !== null) {
      url.searchParams.set(key, value);
    }
  }

  return url.toString();
}

/** Endereço para onde o navegador volta com o erro (negado ou pedido inválido). */
export function errorReturnUrl(redirectUri: string, state: string | null, error: string, description: string, origin: string) {
  return returnUrl(redirectUri, { error, error_description: description, state, iss: origin });
}

/**
 * O usuário autorizou: grava o código (só o hash) e devolve o endereço de retorno com ele. `allowWrite` é a
 * caixa da tela (spec 111); sem ela o código só dá leitura.
 */
export async function issueAuthorizationCode(userId: string, request: ValidAuthorizeRequest, origin: string, allowWrite = false) {
  const code = newSecret("code");

  await database().mcpAuthorizationCode.create({
    data: {
      codeHash: hashSecret(code),
      userId,
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      resource: request.resource,
      scope: grantedScope(request.scope, allowWrite),
      expiresAt: addSeconds(new Date(), AUTHORIZATION_CODE_TTL_SECONDS),
    },
  });

  return returnUrl(request.redirectUri, { code, state: request.state, iss: origin });
}

// --- Token ------------------------------------------------------------------------

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};

function tokenResponse(access: string, refresh: string, scope: string): TokenResponse {
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TOKEN_TTL_SECONDS, refresh_token: refresh, scope };
}

export type TokenRequest = Record<string, string | undefined>;

export async function exchangeAuthorizationCode(body: TokenRequest, origin: string): Promise<TokenResponse> {
  const prisma = database();
  const { code, code_verifier: verifier, client_id: clientId, redirect_uri: redirectUri, resource } = body;

  if (!code || !verifier || !clientId) {
    throw new OAuthError("invalid_request", "Faltam code, code_verifier ou client_id.");
  }

  const stored = await prisma.mcpAuthorizationCode.findUnique({ where: { codeHash: hashSecret(code) } });

  // O código é consumido antes de qualquer outra conferência: uso único, mesmo que falhe depois.
  if (!stored || (await prisma.mcpAuthorizationCode.deleteMany({ where: { id: stored.id } })).count !== 1) {
    throw new OAuthError("invalid_grant", "Código inválido, expirado ou já usado.");
  }

  const valid =
    stored.expiresAt > new Date() &&
    stored.clientId === clientId &&
    redirectUri === stored.redirectUri &&
    verifyPkce(verifier, stored.codeChallenge) &&
    sameResource(stored.resource, resourceUrl(origin)) &&
    (!resource || sameResource(resource, stored.resource));

  if (!valid) {
    throw new OAuthError("invalid_grant", "Código inválido, expirado ou já usado.");
  }

  const access = newSecret("access");
  const refresh = newSecret("refresh");
  const now = new Date();

  await prisma.mcpConnection.create({
    data: {
      userId: stored.userId,
      clientId: stored.clientId,
      resource: stored.resource,
      scope: stored.scope,
      accessTokenHash: hashSecret(access),
      accessExpiresAt: addSeconds(now, ACCESS_TOKEN_TTL_SECONDS),
      refreshTokenHash: hashSecret(refresh),
      refreshExpiresAt: addSeconds(now, REFRESH_TOKEN_TTL_SECONDS),
    },
  });

  return tokenResponse(access, refresh, stored.scope);
}

export async function refreshTokens(body: TokenRequest, origin: string): Promise<TokenResponse> {
  const prisma = database();
  const { refresh_token: presented, client_id: clientId, resource } = body;

  if (!presented || !clientId) {
    throw new OAuthError("invalid_request", "Faltam refresh_token ou client_id.");
  }

  const hash = hashSecret(presented);
  const connection = await prisma.mcpConnection.findFirst({
    where: { OR: [{ refreshTokenHash: hash }, { usedRefreshTokenHashes: { has: hash } }] },
  });
  const invalid = new OAuthError("invalid_grant", "Renovação inválida, expirada ou revogada.");
  const revoke = (id: string) => prisma.mcpConnection.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });

  if (!connection || connection.clientId !== clientId || connection.revokedAt) {
    throw invalid;
  }

  // Uma renovação que já foi trocada (de qualquer geração) voltou a aparecer: alguém a copiou.
  // Encerra a conexão toda, a do dono e a de quem copiou.
  if (connection.refreshTokenHash !== hash) {
    await revoke(connection.id);
    throw invalid;
  }

  if (
    connection.refreshExpiresAt <= new Date() ||
    !sameResource(connection.resource, resourceUrl(origin)) ||
    (resource && !sameResource(resource, connection.resource))
  ) {
    throw invalid;
  }

  const access = newSecret("access");
  const refresh = newSecret("refresh");
  const now = new Date();

  // Só uma de duas renovações simultâneas com o mesmo token vence. A que perde prova que o
  // token foi apresentado duas vezes (reuso): a conexão inteira cai, inclusive a do vencedor.
  const rotated = await prisma.mcpConnection.updateMany({
    where: { id: connection.id, refreshTokenHash: hash, revokedAt: null },
    data: {
      accessTokenHash: hashSecret(access),
      accessExpiresAt: addSeconds(now, ACCESS_TOKEN_TTL_SECONDS),
      refreshTokenHash: hashSecret(refresh),
      usedRefreshTokenHashes: [...connection.usedRefreshTokenHashes, hash].slice(-USED_REFRESH_HISTORY),
      refreshExpiresAt: addSeconds(now, REFRESH_TOKEN_TTL_SECONDS),
    },
  });

  if (rotated.count !== 1) {
    await revoke(connection.id);
    throw invalid;
  }

  return tokenResponse(access, refresh, connection.scope);
}

/** RFC 7009: revoga a conexão do token apresentado; sempre "ok", para não revelar nada. */
export async function revokeByToken(token: string, clientId: string | undefined) {
  const prisma = database();
  const hash = hashSecret(token);

  await prisma.mcpConnection.updateMany({
    where: {
      revokedAt: null,
      ...(clientId ? { clientId } : {}),
      OR: [{ accessTokenHash: hash }, { refreshTokenHash: hash }],
    },
    data: { revokedAt: new Date() },
  });
}

// --- Chamadas ao MCP --------------------------------------------------------------

export type McpPrincipal = {
  connectionId: string;
  userId: string;
  clientId: string;
  clientName: string;
  scope: string;
  /** O endereço do app no pedido. */
  origin?: string;
};

const LAST_USED_GRANULARITY_MS = 60 * 1000;

/** O usuário do token `Bearer`, se ele vale para este servidor agora; senão, nulo. */
export async function authenticateBearer(authorization: string | null, origin: string): Promise<McpPrincipal | null> {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization ?? "");

  if (!match) {
    return null;
  }

  const prisma = database();
  const now = new Date();
  const connection = await prisma.mcpConnection.findUnique({
    where: { accessTokenHash: hashSecret(match[1]) },
    include: { client: { select: { name: true } } },
  });

  if (
    !connection ||
    connection.revokedAt ||
    connection.accessExpiresAt <= now ||
    !sameResource(connection.resource, resourceUrl(origin))
  ) {
    return null;
  }

  await prisma.mcpConnection.updateMany({
    where: {
      id: connection.id,
      OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(now.getTime() - LAST_USED_GRANULARITY_MS) } }],
    },
    data: { lastUsedAt: now },
  });

  return {
    connectionId: connection.id,
    userId: connection.userId,
    clientId: connection.clientId,
    clientName: connection.client.name,
    scope: connection.scope,
    origin,
  };
}

/** A conexão ainda vale e pode gravar? Para o envio de arquivo, que chega depois, sem o token (spec 146). */
export async function connectionCanWrite(connectionId: string, userId: string): Promise<boolean> {
  const connection = await database().mcpConnection.findFirst({
    where: { id: connectionId, userId, revokedAt: null, refreshExpiresAt: { gt: new Date() } },
    select: { scope: true },
  });

  return connection !== null && scopeAllows(connection.scope, WRITE_SCOPE);
}

// --- Gerência (Configuração) ------------------------------------------------------

export type ConnectionSummary = {
  id: string;
  clientName: string;
  scope: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
};

export async function listConnections(userId: string): Promise<ConnectionSummary[]> {
  const rows = await database().mcpConnection.findMany({
    where: { userId, revokedAt: null, refreshExpiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: { id: true, scope: true, createdAt: true, lastUsedAt: true, refreshExpiresAt: true, client: { select: { name: true } } },
  });

  return rows.map((row) => ({
    id: row.id,
    clientName: row.client.name,
    scope: row.scope,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.refreshExpiresAt,
  }));
}

export async function revokeConnection(userId: string, connectionId: string) {
  const result = await database().mcpConnection.updateMany({
    where: { id: connectionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  return result.count === 1;
}

/** Encerra todas as conexões da conta: quem troca a senha porque desconfia de acesso alheio sai de tudo. */
export async function revokeAllConnections(userId: string) {
  const result = await database().mcpConnection.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  return result.count;
}

/** Limpeza oportunista no registro: códigos vencidos, conexões mortas e clientes sem uso. */
export async function pruneExpired() {
  const prisma = database();
  const now = Date.now();
  const week = new Date(now - 7 * DAY_MS);

  await prisma.mcpAuthorizationCode.deleteMany({ where: { expiresAt: { lt: new Date(now - DAY_MS) } } });
  await prisma.mcpConnection.deleteMany({ where: { OR: [{ revokedAt: { lt: week } }, { refreshExpiresAt: { lt: week } }] } });
  await prisma.mcpClient.deleteMany({ where: { createdAt: { lt: week }, connections: { none: {} }, codes: { none: {} } } });
}
