// JSON-RPC 2.0 do MCP "Streamable HTTP" sem estado (spec 109). Sem dependências: o
// servidor só precisa de initialize, ping, tools/list e tools/call.

export type JsonRpcId = string | number;

export type JsonRpcRequest = { jsonrpc: "2.0"; id: JsonRpcId; method: string; params?: unknown };
export type JsonRpcNotification = { jsonrpc: "2.0"; method: string; params?: unknown };

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId | null; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId | null; error: { code: number; message: string; data?: unknown } };

export const RPC_ERRORS = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
} as const;

/** Versões do protocolo que o servidor entende, da mais nova para a mais antiga. */
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

/** Responde com a versão do cliente, se conhecida; senão, com a mais nova do servidor. */
export function negotiateProtocolVersion(requested: unknown) {
  return PROTOCOL_VERSIONS.find((version) => version === requested) ?? PROTOCOL_VERSIONS[0];
}

/** Primeira revisão sem `initialize`, com a versão em cada pedido; este servidor não a implementa (spec 134). */
const FIRST_STATELESS_VERSION = "2026-07-28";

/**
 * Recusa, com HTTP 400, o pedido cujo cabeçalho `MCP-Protocol-Version` é dessa revisão em diante: a 2025-06-18
 * manda recusar versão não suportada, e a 2026-07-28 manda o cliente voltar ao `initialize` quando o 400 não traz
 * um erro "moderno" (-32020, -32021, -32022). O `initialize` nunca é recusado, e cabeçalhos de versões
 * anteriores seguem ignorados, como antes. Nulo: siga.
 */
export function protocolHeaderRejection(header: string | null, body: unknown): JsonRpcResponse | null {
  if (!header || !/^\d{4}-\d{2}-\d{2}$/.test(header) || header < FIRST_STATELESS_VERSION) {
    return null;
  }

  const parsed = parseMessage(body);

  if (parsed.kind === "request" && parsed.message.method === "initialize") {
    return null;
  }

  return rpcError(
    parsed.kind === "request" ? parsed.message.id : null,
    RPC_ERRORS.invalidRequest,
    `Versão do protocolo não suportada: ${header}. Use initialize (${PROTOCOL_VERSIONS.join(", ")}).`,
  );
}

export function rpcResult(id: JsonRpcId | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

export function rpcError(id: JsonRpcId | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

export type ParsedMessage =
  | { kind: "request"; message: JsonRpcRequest }
  | { kind: "notification"; message: JsonRpcNotification }
  | { kind: "response" }
  | { kind: "invalid"; id: JsonRpcId | null };

function isId(value: unknown): value is JsonRpcId {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
}

export function parseMessage(value: unknown): ParsedMessage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { kind: "invalid", id: null };
  }

  const record = value as Record<string, unknown>;
  const id = isId(record.id) ? record.id : null;

  if (record.jsonrpc !== "2.0") {
    return { kind: "invalid", id };
  }

  // Respostas do cliente a pedidos do servidor: este servidor não faz nenhum.
  if (typeof record.method !== "string") {
    return "result" in record || "error" in record ? { kind: "response" } : { kind: "invalid", id };
  }

  if (!("id" in record)) {
    return { kind: "notification", message: { jsonrpc: "2.0", method: record.method, params: record.params } };
  }

  return isId(record.id)
    ? { kind: "request", message: { jsonrpc: "2.0", id: record.id, method: record.method, params: record.params } }
    : { kind: "invalid", id: null };
}
