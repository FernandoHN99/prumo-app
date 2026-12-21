import path from "node:path";

// Sessão do usuário local dos testes (spec 050), gravada pelo projeto "setup".
export const AUTH_STATE = path.join(process.cwd(), "playwright", ".auth", "user.json");

/**
 * O usuário de todo teste manual e de interface, o mesmo com que o dono confere o app (docs/ai-workflow.md).
 * Vem do .env.test (`E2E_USER_EMAIL`), nunca do código: o repositório é público (docs/privacidade.md).
 */
export const TEST_USER_EMAIL = process.env.E2E_USER_EMAIL ?? "";

export function testUser() {
  // As contas ficam no .env.test. `E2E_ACCOUNT=carteira` entra com a conta da carteira congelada do schema `teste`.
  if (process.env.E2E_ACCOUNT === "carteira") {
    const email = process.env.E2E_CARTEIRA_EMAIL;
    const password = process.env.E2E_CARTEIRA_PASSWORD;

    if (!email || !password) {
      throw new Error("Defina E2E_CARTEIRA_EMAIL e E2E_CARTEIRA_PASSWORD no .env.test.");
    }

    return { email, password };
  }

  const email = TEST_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;

  if (!email || !password) {
    throw new Error("Defina E2E_USER_EMAIL e E2E_USER_PASSWORD no .env.test (pnpm auth:user create cria a conta).");
  }

  return { email, password };
}

/** Sem sessão, para os cenários de quem ainda não entrou. */
export const SIGNED_OUT = { cookies: [], origins: [] };
