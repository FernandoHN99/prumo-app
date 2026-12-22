import { rejectForeignRequest } from "@/lib/same-origin-request";
import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { parseImportId } from "@/modules/backup/domain/import-history";
import { TrainingBackupValidationError, previewTrainingBackup, restoreTrainingBackup } from "@/modules/training/application/training-backup";
import type { TrainingRestoreResponse } from "@/modules/training/domain/training-backup-format";

export const dynamic = "force-dynamic";

// Restauração do backup de Treinos (spec 144), em dois passos como a das outras áreas: `check` confere e resume sem
// gravar; `apply` substitui só os dias e os treinos do usuário. Rota, e não Server Action, pelo tamanho do arquivo.
export async function POST(request: Request) {
  const rejection = rejectForeignRequest(request) ?? (await rejectWithoutModule("TRAINING"));

  if (rejection) {
    return rejection;
  }

  let body: { mode?: unknown; backup?: unknown; importId?: unknown };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return invalid("O arquivo não é um JSON válido.");
  }

  if (body.mode !== "check" && body.mode !== "apply") {
    return invalid("Pedido sem o modo da restauração.");
  }

  try {
    if (body.mode === "check") {
      return respond({ state: "checked", preview: await previewTrainingBackup(body.backup) });
    }

    return respond({ state: "restored", counts: await restoreTrainingBackup(body.backup, { importId: parseImportId(body.importId) }) });
  } catch (error) {
    if (error instanceof TrainingBackupValidationError) {
      return invalid(error.message);
    }

    // Só o tipo do erro vai para o log: mensagens do banco podem trazer gastos e treinos.
    console.error("Falha ao restaurar Treinos.", error instanceof Error ? error.name : "erro");
    return respond({ state: "invalid", message: "A restauração falhou e nada foi alterado. Confira se o arquivo está completo." }, 500);
  }
}

function respond(body: TrainingRestoreResponse, status = 200) {
  return Response.json(body, { status });
}

function invalid(message: string) {
  return respond({ state: "invalid", message }, 400);
}
