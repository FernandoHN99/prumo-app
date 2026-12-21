import { AsyncLocalStorage } from "node:async_hooks";

import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/lib/prisma";
import { scopedPrisma } from "@/lib/scoped-prisma";
import { requireSessionUser } from "@/modules/auth/session";

// O cliente com escopo de usuário (spec 050) fica em `scoped-prisma.ts`, sem dependência de sessão, para o job
// agendado poder usá-lo (spec 141). Aqui fica o usuário da operação: o da sessão ou o de `runAsUser`.
export { SCOPED_USER, scopedPrisma } from "@/lib/scoped-prisma";

type UserContext = { userId: string; undo: boolean };

const userContext = new AsyncLocalStorage<UserContext>();

/**
 * Roda uma operação como um usuário, fora de um pedido do navegador: os roteiros
 * de terminal, como o backup (`pnpm backup:export --user`), e o MCP. Com
 * `undo: false` as gravações da carteira não guardam o desfazer (spec 117): o MCP
 * não tem desfazer, e a fotografia do mês seria gravada à toa.
 */
export function runAsUser<T>(userId: string, operation: () => Promise<T>, options: { undo?: boolean } = {}) {
  return userContext.run({ userId, undo: options.undo ?? true }, operation);
}

/** O desfazer das alterações de mês está ligado nesta operação? Sim, salvo no `runAsUser(..., { undo: false })`. */
export function undoEnabled() {
  return userContext.getStore()?.undo ?? true;
}

/** Usuário da operação: o do roteiro, se houver, ou o da sessão do pedido. */
export async function currentUserId() {
  return userContext.getStore()?.userId ?? (await requireSessionUser()).id;
}

/**
 * Cliente do usuário da sessão. Sem banco configurado, nulo, como
 * `getPrismaClient`. Sem sessão, leva à página de entrada; as rotas de API
 * conferem a sessão antes e respondem 401.
 */
export async function getUserDb(): Promise<PrismaClient | null> {
  const prisma = getPrismaClient();

  if (!prisma) {
    return null;
  }

  return scopedPrisma(prisma, await currentUserId());
}
