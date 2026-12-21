import type { AppModule } from "@/generated/prisma/enums";
import { getPrismaClient } from "@/lib/prisma";
import { currentUserId } from "@/lib/user-db";

/**
 * Liga ou desliga uma área para o usuário da operação (spec 121). Só o próprio usuário, pelo id da sessão:
 * nenhuma entrada do navegador escolhe de quem é a linha. Desligar não apaga os dados da área, só a
 * concessão; ligar de novo traz tudo de volta.
 */
export async function setAreaEnabled(module: AppModule, enabled: boolean): Promise<void> {
  const prisma = getPrismaClient();

  if (!prisma) {
    throw new Error("O banco de dados não está disponível.");
  }

  const userId = await currentUserId();

  if (enabled) {
    await prisma.moduleGrant.upsert({
      where: { userId_module: { userId, module } },
      create: { userId, module },
      update: {},
    });
  } else {
    await prisma.moduleGrant.deleteMany({ where: { userId, module } });
  }
}
