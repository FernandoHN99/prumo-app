import { BAD_HOST, json, oauthError, preflight } from "@/modules/mcp/application/http";
import { OAuthError, registerClient } from "@/modules/mcp/application/oauth";
import { requestOrigin } from "@/modules/mcp/application/origin";

export const dynamic = "force-dynamic";

// Registro dinâmico de clientes (RFC 7591, specs 109 e 134). Aberto, porque o Claude e o ChatGPT se
// registram sozinhos, mas só aceita os endereços de retorno deles ou do computador local.
export async function POST(request: Request) {
  if (!requestOrigin(request)) {
    return BAD_HOST();
  }

  try {
    const body = await request.json().catch(() => {
      throw new OAuthError("invalid_client_metadata", "Envie um JSON.");
    });
    return json(await registerClient(body), 201);
  } catch (error) {
    return oauthError(error);
  }
}

export const OPTIONS = preflight;
