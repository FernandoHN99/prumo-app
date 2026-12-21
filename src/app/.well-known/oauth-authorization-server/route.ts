import { authorizationServerMetadata, BAD_HOST, json, preflight } from "@/modules/mcp/application/http";
import { requestOrigin } from "@/modules/mcp/application/origin";

export const dynamic = "force-dynamic";

// Metadados do servidor de autorização (RFC 8414, spec 109).
export function GET(request: Request) {
  const origin = requestOrigin(request);
  return origin ? json(authorizationServerMetadata(origin)) : BAD_HOST();
}

export const OPTIONS = preflight;
