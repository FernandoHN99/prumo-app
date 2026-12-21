import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import type { PrismaClient } from "@/generated/prisma/client";
import type { AppModule, AppRole } from "@/generated/prisma/enums";
import { getPrismaClient } from "@/lib/prisma";
import { currentUserId } from "@/lib/user-db";
import { getChangeVersion } from "@/modules/access/application/change-version";
import { homeHref } from "@/modules/access/domain/areas";
import { getSessionUser, requireSessionUser, type SessionUser } from "@/modules/auth/session";

// Acesso por área (spec 081). As concessões e os papéis ficam no banco, ligados
// ao id do usuário, e são lidos aqui a partir da sessão confirmada no servidor:
// nada que venha do navegador (e-mail, papel, módulo) decide o acesso. Sem a
// concessão, a área não existe para o usuário: páginas e rotas respondem 404.

export type UserAccess = { modules: AppModule[]; roles: AppRole[] };

const NO_ACCESS: UserAccess = { modules: [], roles: [] };

export class ModuleAccessError extends Error {
  constructor() {
    super("Área não disponível: ela não está ligada para este usuário (liga-se na Configuração).");
  }
}

/** Concessões e papéis de um usuário; também para os roteiros de terminal. */
export async function readUserAccess(prisma: PrismaClient, userId: string): Promise<UserAccess> {
  const [modules, roles] = await Promise.all([
    prisma.moduleGrant.findMany({ where: { userId }, select: { module: true }, orderBy: { module: "asc" } }),
    prisma.roleGrant.findMany({ where: { userId }, select: { role: true }, orderBy: { role: "asc" } }),
  ]);

  return { modules: modules.map((grant) => grant.module), roles: roles.map((grant) => grant.role) };
}

const accessOf = cache(async (userId: string): Promise<UserAccess> => {
  const prisma = getPrismaClient();
  return prisma ? readUserAccess(prisma, userId) : NO_ACCESS;
});

/** Usuário da sessão com as áreas dele, para o menu; nulo sem sessão. */
export async function getSessionAccess(): Promise<{ user: SessionUser; access: UserAccess } | null> {
  const user = await getSessionUser();
  return user ? { user, access: await accessOf(user.id) } : null;
}

/** Para as páginas da área: sem sessão leva à entrada; sem concessão, 404. */
export async function requireModulePage(module: AppModule): Promise<SessionUser> {
  const user = await requireSessionUser();
  // A versão dos dados é lida antes deles (spec 122); a moldura reaproveita o mesmo valor.
  const [{ modules }] = await Promise.all([accessOf(user.id), getChangeVersion(user.id)]);

  if (!modules.includes(module)) {
    notFound();
  }

  return user;
}

/**
 * Para a entrada `/` (spec 121): sem a concessão, o usuário não vê um 404 na porta de casa, e sim a primeira
 * área que ligou (ou a Configuração, onde liga as áreas).
 */
export async function requireModulePageOrHome(module: AppModule): Promise<SessionUser> {
  const user = await requireSessionUser();
  const [{ modules }] = await Promise.all([accessOf(user.id), getChangeVersion(user.id)]);

  if (!modules.includes(module)) {
    redirect(homeHref(modules));
  }

  return user;
}

/**
 * Usuário da operação com a concessão conferida: o da sessão ou o do roteiro
 * (`runAsUser`). Sem a concessão, `ModuleAccessError`. Toda leitura e gravação
 * dos dados de uma área passa por aqui (getFamilyDb).
 *
 * As concessões vêm de `accessOf`, que o cache do React lê uma vez por
 * renderização (spec 119): uma tela que chama o cliente da área mais de uma vez,
 * ou a moldura e a página, não repete as duas consultas. Fora da renderização,
 * como nas rotas de API, no MCP e nos roteiros, o cache não guarda nada e cada
 * conferência lê o banco de novo, então uma concessão revogada vale na chamada
 * seguinte.
 */
export async function assertModuleAccess(module: AppModule): Promise<string> {
  const userId = await currentUserId();

  if (!(await accessOf(userId)).modules.includes(module)) {
    throw new ModuleAccessError();
  }

  return userId;
}

/** Para as rotas de API: 401 sem sessão e 404 sem a concessão. */
export async function rejectWithoutModule(module: AppModule): Promise<Response | null> {
  const user = await getSessionUser();

  if (!user) {
    return Response.json({ message: "Entre no aplicativo para continuar." }, { status: 401 });
  }

  return (await accessOf(user.id)).modules.includes(module)
    ? null
    : Response.json({ message: "Página não encontrada." }, { status: 404 });
}
