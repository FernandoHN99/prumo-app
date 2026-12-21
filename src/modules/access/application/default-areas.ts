import { getPrismaClient } from "@/lib/prisma";
import { DEFAULT_MODULES } from "@/modules/access/domain/area-toggles";

/**
 * As áreas que uma conta nova já traz ligadas (specs 121 e 135): Investimentos e as calculadoras, que não guardam dados.
 * Chamado pelo gancho de criação de usuário do login (`auth.ts`), também para as contas criadas por
 * `pnpm auth:user`. Fica fora de `area-settings.ts` para o login não importar o módulo que importa o login.
 */
export async function grantDefaultAreas(userId: string): Promise<void> {
  const prisma = getPrismaClient();

  if (!prisma) {
    return;
  }

  await prisma.moduleGrant.createMany({
    data: DEFAULT_MODULES.map((module) => ({ userId, module })),
    skipDuplicates: true,
  });
}
