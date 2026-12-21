"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireSessionUser } from "@/modules/auth/session";
import { revokeConnection } from "@/modules/mcp/application/oauth";

export type McpActionResult = { ok: boolean; message: string };

// Desconectar um cliente do MCP (spec 109): revoga os tokens na hora. Só a conta dona da
// conexão consegue; o id vem do navegador, o dono, da sessão.
export async function revokeMcpConnectionAction(connectionId: unknown): Promise<McpActionResult> {
  const user = await requireSessionUser();
  const id = z.string().uuid().safeParse(connectionId);

  if (!id.success) {
    return { ok: false, message: "Conexão inválida." };
  }

  const revoked = await revokeConnection(user.id, id.data).catch(() => false);

  if (!revoked) {
    return { ok: false, message: "Não foi possível desconectar. Atualize a página e tente de novo." };
  }

  revalidatePath("/configuracao");
  return { ok: true, message: "Conexão desfeita. O acesso foi revogado." };
}
