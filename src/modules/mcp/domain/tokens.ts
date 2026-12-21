import { createHash, randomBytes } from "node:crypto";

// Vida dos segredos do MCP (spec 109). O acesso é curto; a renovação gira a cada uso.
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const AUTHORIZATION_CODE_TTL_SECONDS = 5 * 60;

/**
 * Escopos (spec 111): `leitura` (as ferramentas de consulta) e `escrita` (as que lançam, alteram e apagam).
 * Quem tem `escrita` também lê; o valor emitido é "leitura" ou "leitura escrita". Conexões anteriores à
 * spec 111 têm só "leitura" e continuam sem escrever.
 */
export const READ_SCOPE = "leitura";
export const WRITE_SCOPE = "escrita";
export const SUPPORTED_SCOPES = [READ_SCOPE, WRITE_SCOPE] as const;
export type McpScope = (typeof SUPPORTED_SCOPES)[number];
/** Pedido de renovação de quem segue o OpenID (spec 134). A renovação sempre é emitida: não é uma permissão. */
export const OFFLINE_SCOPE = "offline_access";

/** Prefixos legíveis ajudam os verificadores de segredos a achar um vazamento. */
export type SecretKind = "code" | "access" | "refresh";
const PREFIXES: Record<SecretKind, string> = { code: "pfc_", access: "pfa_", refresh: "pfr_" };

export function newSecret(kind: SecretKind) {
  return `${PREFIXES[kind]}${randomBytes(32).toString("base64url")}`;
}

/** O banco guarda só o hash: quem lê a tabela não consegue usar o token. */
export function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

/** Escopo pedido → escopo que o pedido representa; nulo se pedir algo que não existe. `offline_access` é ignorado. */
export function resolveScope(requested: string | null | undefined): string | null {
  const wanted = (requested ?? "").split(/\s+/).filter((scope) => scope && scope !== OFFLINE_SCOPE);

  if (wanted.length === 0) {
    return READ_SCOPE;
  }

  if (!wanted.every((scope) => (SUPPORTED_SCOPES as readonly string[]).includes(scope))) {
    return null;
  }

  return wanted.includes(WRITE_SCOPE) ? `${READ_SCOPE} ${WRITE_SCOPE}` : READ_SCOPE;
}

/**
 * O que o usuário concedeu na tela de consentimento: a escrita só vale se foi pedida **e** a caixa
 * foi marcada; a tela nunca amplia o que o cliente pediu.
 */
export function grantedScope(requested: string, allowWrite: boolean): string {
  return allowWrite && scopeAllows(requested, WRITE_SCOPE) ? `${READ_SCOPE} ${WRITE_SCOPE}` : READ_SCOPE;
}

/** O escopo guardado na conexão cobre o que a ferramenta exige? Compara palavras inteiras. */
export function scopeAllows(granted: string, needed: McpScope): boolean {
  return granted.split(" ").includes(needed);
}

export function addSeconds(date: Date, seconds: number) {
  return new Date(date.getTime() + seconds * 1000);
}
