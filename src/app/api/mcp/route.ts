import { BAD_HOST, json, noContent, preflight, unauthorized } from "@/modules/mcp/application/http";
import { authenticateBearer } from "@/modules/mcp/application/oauth";
import { requestOrigin } from "@/modules/mcp/application/origin";
import { handleRpcBody } from "@/modules/mcp/application/server";
import { READ_SCOPE, scopeAllows } from "@/modules/mcp/domain/tokens";
import { protocolHeaderRejection, RPC_ERRORS, rpcError } from "@/modules/mcp/domain/jsonrpc";

export const dynamic = "force-dynamic";

const MAX_BODY_CHARS = 100_000;

// Servidor MCP (specs 109 e 111), "Streamable HTTP" sem estado. Cada POST exige
// o token `Bearer` do OAuth; sem ele, 401 com o endereço dos metadados, que é por onde o
// cliente (Claude, ChatGPT) descobre o fluxo de autorização.
export async function POST(request: Request) {
  const origin = requestOrigin(request);

  if (!origin) {
    return BAD_HOST();
  }

  const presented = request.headers.get("authorization");
  const principal = await authenticateBearer(presented, origin).catch((error: unknown) => {
    console.error("MCP: falha ao conferir o token.", error);
    return null;
  });

  if (!principal || !scopeAllows(principal.scope, READ_SCOPE)) {
    return unauthorized(origin, presented !== null);
  }

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_CHARS) {
    return json(rpcError(null, RPC_ERRORS.invalidRequest, "Pedido grande demais."), 413);
  }

  const text = await request.text();

  if (text.length > MAX_BODY_CHARS) {
    return json(rpcError(null, RPC_ERRORS.invalidRequest, "Pedido grande demais."), 413);
  }

  let body: unknown;

  try {
    body = JSON.parse(text);
  } catch {
    return json(rpcError(null, RPC_ERRORS.parse, "JSON inválido."), 400);
  }

  const rejected = protocolHeaderRejection(request.headers.get("mcp-protocol-version"), body);

  if (rejected) {
    return json(rejected, 400);
  }

  const outcome = await handleRpcBody(body, principal);
  return outcome.status === 202 ? noContent(202) : json(outcome.body);
}

// Sem fluxo de eventos nem sessão para encerrar: o servidor só responde a POST.
const NOT_ALLOWED = () => noContent(405, { allow: "POST, OPTIONS" });
export const GET = NOT_ALLOWED;
export const DELETE = NOT_ALLOWED;
export const OPTIONS = preflight;
