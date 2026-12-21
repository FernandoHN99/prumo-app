import { getPrismaClient } from "@/lib/prisma";
import { getSessionUser } from "@/modules/auth/session";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

// Marca de mudança dos dados do usuário (spec 122): a tela aberta consulta este número a cada poucos segundos e se
// atualiza quando ele sobe. Uma linha por chave primária; só do usuário da sessão, sem dado nenhum além do número.
export async function GET() {
  const user = await getSessionUser();

  if (!user) {
    return Response.json({ message: "Entre no aplicativo para continuar." }, { status: 401, headers: NO_STORE });
  }

  const prisma = getPrismaClient();

  if (!prisma) {
    return Response.json({ message: "O banco de dados não está disponível." }, { status: 503, headers: NO_STORE });
  }

  const mark = await prisma.userChangeMark.findUnique({ where: { userId: user.id }, select: { version: true } });

  return Response.json({ version: String(mark?.version ?? 0) }, { headers: NO_STORE });
}
