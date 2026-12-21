import { BAD_HOST, json, preflight, protectedResourceMetadata } from "@/modules/mcp/application/http";
import { requestOrigin } from "@/modules/mcp/application/origin";

export const dynamic = "force-dynamic";

// Variante sem o caminho do recurso: clientes que sondam a raiz do host (spec 109).
export function GET(request: Request) {
  const origin = requestOrigin(request);
  return origin ? json(protectedResourceMetadata(origin)) : BAD_HOST();
}

export const OPTIONS = preflight;
