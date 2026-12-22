import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { attachPlanFile, DietEditError, savePhoto } from "@/modules/diet/application/diet-editing";
import { photoFieldsSchema } from "@/modules/diet/application/diet-input";
import { connectionCanWrite } from "@/modules/mcp/application/oauth";
import { DIET_SCREENS, refreshScreens } from "@/modules/mcp/application/write-kit";
import type { UploadGrant } from "@/modules/mcp/domain/upload-grant";

// Recebe o arquivo do envio direto (spec 146). O código já foi conferido; aqui se confere o que pode ter mudado desde que
// ele saiu: a conexão ainda vale e grava, a área ainda está ligada, o check-in ou a dieta ainda existe e é do usuário.

export type UploadResult = { status: number; body: { ok: boolean; mensagem: string; id?: string } };

const refuse = (status: number, mensagem: string): UploadResult => ({ status, body: { ok: false, mensagem } });

export async function connectionStillWrites(grant: UploadGrant) {
  return connectionCanWrite(grant.connectionId, grant.userId);
}

export async function receiveUpload({ connectionId, userId, target }: UploadGrant, bytes: Uint8Array): Promise<UploadResult> {
  const log = (extra: Record<string, unknown>) => console.info(JSON.stringify({ evento: "mcp", conexao: connectionId, ferramenta: "envio_direto", acesso: "escrita", tipo: target.kind, ...extra }));

  try {
    const body = await runAsUser(
      userId,
      async () => {
        if (target.kind === "pdf") {
          await attachPlanFile(target.planId, bytes, target.fileName);
          return { ok: true, mensagem: "PDF guardado.", id: target.planId };
        }

        const { id, created } = await savePhoto(photoFieldsSchema.parse(target.photo), bytes, { replace: target.replace ?? undefined });
        return { ok: true, mensagem: created ? "Foto guardada." : "Foto trocada.", id };
      },
      { undo: false },
    );
    await refreshScreens(DIET_SCREENS);
    log({ etapa: "execucao" });
    return { status: 200, body };
  } catch (error) {
    if (error instanceof DietEditError) {
      log({ erro: "pedido" });
      return refuse(400, error.message);
    }

    if (error instanceof ModuleAccessError) {
      log({ erro: "area" });
      return refuse(403, "Esta área não está ligada para este usuário.");
    }

    // Só o tipo do erro: nada de dado de saúde no log.
    console.error("MCP: falha no envio direto.", error instanceof Error ? error.name : typeof error);
    log({ erro: "interno" });
    return refuse(500, "Não foi possível guardar o arquivo. Tente de novo.");
  }
}
