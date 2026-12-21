import { allowedHosts, originOf } from "@/modules/auth/access";

// De onde o servidor MCP fala (spec 109): o host do pedido, aceito só se for um dos
// do app (`allowedHosts`: localhost no desenvolvimento; os da Vercel na produção,
// mais AUTH_ALLOWED_HOSTS). Um host forjado no cabeçalho não vira o `issuer` nem o
// endereço do recurso nos metadados.

export function requestOrigin(
  request: { headers: { get(name: string): string | null } },
  env: Record<string, string | undefined> = process.env,
) {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();

  return host && allowedHosts(env).includes(host) ? originOf(host) : null;
}

/** Endereço do MCP: o `resource` dos tokens (RFC 8707). */
export function resourceUrl(origin: string) {
  return `${origin}/api/mcp`;
}

export function sameResource(a: string, b: string) {
  return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
}

export function protectedResourceMetadataUrl(origin: string) {
  return `${origin}/.well-known/oauth-protected-resource/api/mcp`;
}

export function authorizationEndpoint(origin: string) {
  return `${origin}/autorizar`;
}
