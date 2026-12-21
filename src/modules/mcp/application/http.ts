import { OAuthError } from "@/modules/mcp/application/oauth";
import { authorizationEndpoint, protectedResourceMetadataUrl, resourceUrl } from "@/modules/mcp/application/origin";
import { OFFLINE_SCOPE, READ_SCOPE, WRITE_SCOPE } from "@/modules/mcp/domain/tokens";

// Respostas HTTP comuns às rotas do OAuth e do MCP (spec 109). O CORS é aberto porque
// nenhuma delas usa cookie: quem manda é o token `Bearer` (ou, nos metadados, ninguém),
// e o Inspector do MCP roda num navegador.

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id, accept",
  "access-control-expose-headers": "www-authenticate, mcp-protocol-version",
  "access-control-max-age": "86400",
};

export function preflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CORS_HEADERS, "cache-control": "no-store", ...headers } });
}

export function noContent(status: number, headers: Record<string, string> = {}) {
  return new Response(null, { status, headers: { ...CORS_HEADERS, ...headers } });
}

/** RFC 6749: erro do OAuth em JSON, sem detalhes internos. */
export function oauthError(error: unknown) {
  if (error instanceof OAuthError) {
    return json({ error: error.code, error_description: error.message }, error.status);
  }

  console.error("OAuth: erro inesperado.", error);
  return json({ error: "server_error", error_description: "Erro interno." }, 500);
}

export const BAD_HOST = () => json({ error: "invalid_request", error_description: "Host não permitido." }, 400);

/** RFC 9728: metadados do recurso protegido (o MCP) e quem o autoriza. */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [READ_SCOPE, WRITE_SCOPE],
    resource_name: "Prumo (MCP)",
  };
}

/** RFC 8414: metadados do servidor de autorização. */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: authorizationEndpoint(origin),
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    // `offline_access` só aqui: pedido de renovação, não permissão do recurso (spec 134).
    scopes_supported: [READ_SCOPE, WRITE_SCOPE, OFFLINE_SCOPE],
    authorization_response_iss_parameter_supported: true,
  };
}

export function unauthorized(origin: string, invalidToken: boolean) {
  const challenge = [
    'Bearer realm="prumo"',
    `resource_metadata="${protectedResourceMetadataUrl(origin)}"`,
    `scope="${READ_SCOPE} ${WRITE_SCOPE}"`,
    ...(invalidToken ? ['error="invalid_token"'] : []),
  ].join(", ");

  return json({ error: "unauthorized", error_description: "Autorize o acesso para continuar." }, 401, { "www-authenticate": challenge });
}
