// Endereços de retorno aceitos no registro e na autorização (specs 109 e 134). O registro
// de clientes é aberto (RFC 7591), então só vale quem volta para o Claude
// (claude.ai/claude.com), para o ChatGPT (chatgpt.com) ou para o próprio computador do
// usuário (Claude Code, que sobe um servidor local numa porta qualquer). Mais os de
// MCP_EXTRA_REDIRECT_URIS.

const FIXED_REDIRECT_URIS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
  "https://chatgpt.com/connector_platform_oauth_redirect",
];

// O outro retorno do ChatGPT leva um identificador por conexão (developers.openai.com/plugins/build/auth).
// A conferência é no texto cru, não na URL interpretada: porta, consulta, fragmento, credenciais, outro host,
// `..` e `%xx` ficam todos de fora.
const CHATGPT_CALLBACK = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function extraRedirectUris(env: Record<string, string | undefined>) {
  return (env.MCP_EXTRA_REDIRECT_URIS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parse(value: string) {
  try {
    const url = new URL(value);
    // Sem fragmento nem credenciais embutidas, como pede a RFC 6749 e a 8252.
    return url.hash || url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function isLoopback(url: URL) {
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

export function isAllowedRedirectUri(value: string, env: Record<string, string | undefined> = process.env) {
  const url = parse(value);

  if (!url) {
    return false;
  }

  return isLoopback(url) || FIXED_REDIRECT_URIS.includes(value) || CHATGPT_CALLBACK.test(value) || extraRedirectUris(env).includes(value);
}

/**
 * O endereço pedido na autorização é um dos registrados: igual, ou no loopback com
 * outra porta (RFC 8252, seção 7.3: a porta do app local muda a cada execução).
 */
export function redirectUriMatches(registered: readonly string[], requested: string) {
  if (registered.includes(requested)) {
    return true;
  }

  const wanted = parse(requested);

  if (!wanted || !isLoopback(wanted)) {
    return false;
  }

  return registered.some((entry) => {
    const known = parse(entry);
    return (
      known !== null &&
      isLoopback(known) &&
      known.hostname === wanted.hostname &&
      known.pathname === wanted.pathname &&
      known.search === wanted.search
    );
  });
}
