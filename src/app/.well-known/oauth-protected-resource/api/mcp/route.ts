import { BAD_HOST, json, preflight, protectedResourceMetadata } from "@/modules/mcp/application/http";
import { requestOrigin } from "@/modules/mcp/application/origin";

export const dynamic = "force-dynamic";

// Metadados do recurso protegido (RFC 9728, spec 109): o cliente lê isto depois do 401 do /api/mcp.
export function GET(request: Request) {
  const origin = requestOrigin(request);
  return origin ? json(protectedResourceMetadata(origin)) : BAD_HOST();
}

export const OPTIONS = preflight;
