import { AsyncLocalStorage } from "node:async_hooks";

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";

import { sendEmail } from "@/lib/email";
import { getPrismaClient } from "@/lib/prisma";
import { grantDefaultAreas } from "@/modules/access/application/default-areas";
import { allowedHosts, isSignUpAllowed, originOf } from "@/modules/auth/access";
import { MIN_PASSWORD_LENGTH } from "@/modules/auth/password-rules";
import { revokeAllConnections } from "@/modules/mcp/application/oauth";
import { buildResetPasswordEmail, resetIdempotencyKey } from "@/modules/auth/reset-email";

// Login com e-mail e senha (spec 050), com Better Auth e sessões no Postgres.
// O cadastro pela tela só aceita os e-mails de AUTH_ALLOWED_EMAILS; o roteiro
// `pnpm auth:user create` cria contas pelo terminal. A senha esquecida se redefine
// por um link enviado pelo Resend (spec 106).

export { MIN_PASSWORD_LENGTH };

/** Validade do link de redefinição, de uso único. */
export const RESET_PASSWORD_TTL_SECONDS = 60 * 60;

/**
 * Roda o envio depois de a resposta sair (`after` do Next): a resposta de "esqueci a
 * senha" não demora mais quando a conta existe, então o tempo não revela quem tem
 * conta. Fora de um pedido (roteiros de terminal), apenas deixa a promessa correr.
 */
function runAfterResponse(promise: Promise<unknown>) {
  try {
    after(() => promise);
  } catch {
    void promise;
  }
}

const signUpOverride = new AsyncLocalStorage<true>();

/** Cria a conta mesmo fora da lista de e-mails: só para o roteiro de terminal. */
export function withSignUpOverride<T>(operation: () => Promise<T>) {
  return signUpOverride.run(true, operation);
}

function createAuth() {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new Error("DATABASE_URL não está configurada.");
  }

  const hosts = allowedHosts();
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;

  return betterAuth({
    appName: "Prumo",
    database: prismaAdapter(prisma, { provider: "postgresql", transaction: true }),
    baseURL: process.env.BETTER_AUTH_URL ?? {
      allowedHosts: hosts,
      fallback: productionHost ? `https://${productionHost}` : "http://localhost:3000",
      protocol: process.env.VERCEL ? "https" : "http",
    },
    trustedOrigins: hosts.map(originOf),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      autoSignIn: true,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TTL_SECONDS,
      // Quem troca a senha porque desconfia de acesso alheio sai de todos os aparelhos.
      revokeSessionsOnPasswordReset: true,
      // O mesmo vale para o assistente conectado pelo MCP (spec 109): os tokens dele não são sessões.
      onPasswordReset: async ({ user }) => {
        await revokeAllConnections(user.id);
      },
      sendResetPassword: async ({ user, url, token }) => {
        const email = buildResetPasswordEmail({
          name: user.name,
          url,
          expiresInMinutes: RESET_PASSWORD_TTL_SECONDS / 60,
        });
        await sendEmail({ to: user.email, ...email, idempotencyKey: resetIdempotencyKey(token) });
      },
    },
    user: { modelName: "user" },
    session: {
      modelName: "session",
      // Sem cache da sessão no cookie (a spec 050 guardava 5 minutos): quem redefine a
      // senha encerra as sessões do usuário (spec 106), e um cookie assinado manteria o
      // acesso das sessões revogadas até o cache vencer. Cada requisição confere a sessão
      // no banco, uma consulta só, porque `getSessionUser` usa `cache()`.
      cookieCache: { enabled: false },
    },
    account: { modelName: "authAccount" },
    verification: { modelName: "verification" },
    // Na Vercel cada instância tem a própria memória: as contagens do limite de
    // tentativas ficam no banco.
    rateLimit: { storage: "database", modelName: "rateLimit" },
    advanced: { database: { generateId: "uuid" }, backgroundTasks: { handler: runAfterResponse } },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!signUpOverride.getStore() && !isSignUpAllowed(user.email)) {
              throw new APIError("FORBIDDEN", {
                message: "Este e-mail não tem permissão para criar conta. Peça acesso a quem administra o aplicativo.",
              });
            }
            return { data: user };
          },
          // Conta nova já traz Investimentos e as calculadoras (CLT × PJ e dieta) ligados; o resto o usuário liga na Configuração (spec 121).
          // Se a gravação falhar, a conta existe e o usuário liga as áreas na Configuração: o cadastro não falha por isso.
          after: async (user) => {
            try {
              await grantDefaultAreas(user.id);
            } catch (error) {
              console.error("Não foi possível ligar as áreas de uma conta nova.", error instanceof Error ? error.name : "erro");
            }
          },
        },
      },
    },
    telemetry: { enabled: false },
    // Deve ser o último: grava os cookies quando a API roda numa Server Action.
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { auth?: Auth };

/** A instância é criada no primeiro uso: o build não tem banco configurado. */
export function getAuth(): Auth {
  return (globalForAuth.auth ??= createAuth());
}
