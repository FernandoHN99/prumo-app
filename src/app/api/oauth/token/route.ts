import { BAD_HOST, json, oauthError, preflight } from "@/modules/mcp/application/http";
import { exchangeAuthorizationCode, OAuthError, refreshTokens, type TokenRequest } from "@/modules/mcp/application/oauth";
import { requestOrigin } from "@/modules/mcp/application/origin";

export const dynamic = "force-dynamic";

const NO_CACHE = { pragma: "no-cache" };

async function readBody(request: Request): Promise<TokenRequest> {
  const text = await request.text();

  if (text.length > 16_384) {
    throw new OAuthError("invalid_request", "Pedido grande demais.");
  }

  const body: TokenRequest = {};

  if ((request.headers.get("content-type") ?? "").includes("json")) {
    const parsed: unknown = JSON.parse(text || "{}");
    for (const [key, value] of Object.entries(parsed && typeof parsed === "object" ? parsed : {})) {
      if (typeof value === "string") body[key] = value;
    }
  } else {
    for (const [key, value] of new URLSearchParams(text)) {
      body[key] ??= value;
    }
  }

  // Cliente público: o client_id vem no corpo; alguns clientes o mandam no Basic, sem segredo.
  const basic = /^Basic\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");

  if (!body.client_id && basic) {
    body.client_id = decodeURIComponent(Buffer.from(basic[1], "base64").toString("utf8").split(":")[0]);
  }

  return body;
}

// Troca do código (com o verificador PKCE) e renovação com rotação (RFC 6749, spec 109).
export async function POST(request: Request) {
  const origin = requestOrigin(request);

  if (!origin) {
    return BAD_HOST();
  }

  try {
    const body = await readBody(request).catch((error: unknown) => {
      throw error instanceof OAuthError ? error : new OAuthError("invalid_request", "Pedido ilegível.");
    });

    if (body.grant_type === "authorization_code") {
      return json(await exchangeAuthorizationCode(body, origin), 200, NO_CACHE);
    }

    if (body.grant_type === "refresh_token") {
      return json(await refreshTokens(body, origin), 200, NO_CACHE);
    }

    throw new OAuthError("unsupported_grant_type", "grant_type aceitos: authorization_code e refresh_token.");
  } catch (error) {
    return oauthError(error);
  }
}

export const OPTIONS = preflight;
