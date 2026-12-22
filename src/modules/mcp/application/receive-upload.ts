import { runAsUser } from "@/lib/user-db";
import { ModuleAccessError } from "@/modules/access/application/module-access";
import { attachPlanFile, DietEditError, savePhoto } from "@/modules/diet/application/diet-editing";
import { photoFieldsSchema } from "@/modules/diet/application/diet-input";
import { IncomeEditError } from "@/modules/income/application/income-editing";
import { receivePayslip, timesheetPreview } from "@/modules/mcp/application/income-file-tools";
import { connectionCanWrite } from "@/modules/mcp/application/oauth";
import { receiveTimesheet } from "@/modules/mcp/application/timesheet-upload";
import type { ToolOutput } from "@/modules/mcp/application/tool-kit";
import { DIET_SCREENS, INCOME_SCREENS, refreshScreens, writeOutput } from "@/modules/mcp/application/write-kit";
import type { UploadGrant } from "@/modules/mcp/domain/upload-grant";

// Recebe o arquivo do envio direto (spec 146). O código já foi conferido; aqui se confere o que pode ter mudado desde que
// ele saiu: a conexão ainda vale e grava, a área ainda está ligada, o registro ainda existe e é do usuário.

export type UploadResult = { status: number; body: Record<string, unknown> & { ok: boolean } };

const refuse = (status: number, mensagem: string): UploadResult => ({ status, body: { ok: false, mensagem } });

export async function connectionStillWrites(grant: UploadGrant) {
  return connectionCanWrite(grant.connectionId, grant.userId);
}

export async function receiveUpload({ connectionId, userId, target }: UploadGrant, bytes: Uint8Array, origin: string): Promise<UploadResult> {
  const log = (extra: Record<string, unknown>) => console.info(JSON.stringify({ evento: "mcp", conexao: connectionId, ferramenta: "envio_direto", acesso: "escrita", tipo: target.kind, ...extra }));

  try {
    const output = await runAsUser(
      userId,
      async (): Promise<ToolOutput> => {
        if (target.kind === "pdf") {
          await attachPlanFile(target.planId, bytes, target.fileName);
          return { payload: { ok: true, mensagem: "PDF guardado.", id: target.planId } };
        }

        if (target.kind === "holerite") {
          return receivePayslip(target.monthId, bytes, target.fileName);
        }

        if (target.kind === "folha") {
          const result = await receiveTimesheet(target, bytes);
          return result.step === "preview"
            ? { rows: 0, stage: "previa", payload: timesheetPreview({ connectionId, userId, origin }, result) }
            : writeOutput("Folha importada.", result.changes, { meses_gravados: result.months });
        }

        const { id, created } = await savePhoto(photoFieldsSchema.parse(target.photo), bytes, { replace: target.replace ?? undefined });
        return { payload: { ok: true, mensagem: created ? "Foto guardada." : "Foto trocada.", id } };
      },
      { undo: false },
    );

    if (output.stage !== "previa") {
      await refreshScreens(target.kind === "holerite" || target.kind === "folha" ? INCOME_SCREENS : DIET_SCREENS);
    }

    log({ etapa: output.stage ?? "execucao" });
    return { status: 200, body: output.payload as UploadResult["body"] };
  } catch (error) {
    if (error instanceof DietEditError || error instanceof IncomeEditError) {
      log({ erro: "pedido" });
      return refuse(400, error.message);
    }

    if (error instanceof ModuleAccessError) {
      log({ erro: "area" });
      return refuse(403, "Esta área não está ligada para este usuário.");
    }

    // Só o tipo do erro: nada de dado de saúde ou de renda no log.
    console.error("MCP: falha no envio direto.", error instanceof Error ? error.name : typeof error);
    log({ erro: "interno" });
    return refuse(500, "Não foi possível guardar o arquivo. Tente de novo.");
  }
}
