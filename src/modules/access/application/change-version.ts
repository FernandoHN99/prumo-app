import { cache } from "react";

import { getPrismaClient } from "@/lib/prisma";

/**
 * A marca de mudança dos dados do usuário (spec 122), como texto. Na renderização o cache do React a lê uma vez por
 * pedido: a guarda da página a pede antes de a tela ler os dados, e a moldura reaproveita o mesmo valor, que é a versão
 * com que aquela tela foi montada. Uma gravação no meio da leitura no máximo causa uma releitura a mais, nunca a perda
 * de uma mudança. Se a leitura falhar, nulo: a atualização ao vivo não pode derrubar uma tela.
 */
export const getChangeVersion = cache(async (userId: string): Promise<string | null> => {
  const prisma = getPrismaClient();

  if (!prisma) {
    return null;
  }

  try {
    const mark = await prisma.userChangeMark.findUnique({ where: { userId }, select: { version: true } });
    return String(mark?.version ?? 0);
  } catch {
    return null;
  }
});
