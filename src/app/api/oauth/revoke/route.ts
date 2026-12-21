import { BAD_HOST, json, noContent, preflight } from "@/modules/mcp/application/http";
import { revokeByToken } from "@/modules/mcp/application/oauth";
import { requestOrigin } from "@/modules/mcp/application/origin";

export const dynamic = "force-dynamic";

// Revogação (RFC 7009, spec 109): responde 200 quando a operação termina, exista o token ou não,
// para não revelar nada. Falha de infraestrutura é 503: o cliente não pode achar que revogou.
export async function POST(request: Request) {
  if (!requestOrigin(request)) {
    return BAD_HOST();
  }

  const params = new URLSearchParams((await request.text().catch(() => "")).slice(0, 16_384));
  const token = params.get("token");

  if (!token) {
    return json({ error: "invalid_request", error_description: "Falta o token." }, 400);
  }

  try {
    await revokeByToken(token, params.get("client_id") ?? undefined);
  } catch (error) {
    console.error("OAuth: falha ao revogar.", error);
    return json({ error: "temporarily_unavailable", error_description: "Não foi possível revogar agora. Tente de novo." }, 503, {
      "retry-after": "5",
    });
  }

  return noContent(200);
}

export const OPTIONS = preflight;
