import { rejectForeignRequest } from "@/lib/same-origin-request";
import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { parseImportId } from "@/modules/backup/domain/import-history";
import { HealthBackupValidationError, previewHealthBackup, restoreHealthBackup } from "@/modules/health/application/health-backup";
import type { HealthRestoreResponse } from "@/modules/health/domain/health-backup-format";

export const dynamic = "force-dynamic";

// Restauração do backup de Saúde (spec 120), em dois passos como a das outras áreas: `check` confere e resume sem
// gravar; `apply` substitui só os remédios e as doses do usuário. Rota, e não Server Action, pelo tamanho do arquivo.
export async function POST(request: Request) {
  const rejection = rejectForeignRequest(request) ?? (await rejectWithoutModule("HEALTH"));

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
      return respond({ state: "checked", preview: await previewHealthBackup(body.backup) });
    }

    return respond({ state: "restored", counts: await restoreHealthBackup(body.backup, { importId: parseImportId(body.importId) }) });
  } catch (error) {
    if (error instanceof HealthBackupValidationError) {
      return invalid(error.message);
    }

    // Só o tipo do erro vai para o log: mensagens do banco podem trazer doses, motivos e nomes.
    console.error("Falha ao restaurar Saúde.", error instanceof Error ? error.name : "erro");
    return respond({ state: "invalid", message: "A restauração falhou e nada foi alterado. Confira se o arquivo está completo." }, 500);
  }
}

function respond(body: HealthRestoreResponse, status = 200) {
  return Response.json(body, { status });
}

function invalid(message: string) {
  return respond({ state: "invalid", message }, 400);
}
