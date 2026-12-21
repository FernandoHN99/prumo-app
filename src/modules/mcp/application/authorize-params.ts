import type { AuthorizeParams } from "@/modules/mcp/application/oauth";

const PARAMS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "state",
  "scope",
  "resource",
] as const;

/** Só os parâmetros do OAuth, com tamanho limitado, lidos da query do pedido original. */
export function readAuthorizeParams(search: string | URLSearchParams): AuthorizeParams {
  const source = typeof search === "string" ? new URLSearchParams(search) : search;
  const params: AuthorizeParams = {};

  for (const key of PARAMS) {
    const value = source.get(key);

    if (value !== null) {
      params[key] = value.slice(0, 2048);
    }
  }

  return params;
}
