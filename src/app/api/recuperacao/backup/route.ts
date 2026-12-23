import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { exportRecoveryBackup } from "@/modules/recovery/application/recovery-backup";
import { recoveryBackupFileName } from "@/modules/recovery/domain/recovery-backup-format";

export const dynamic = "force-dynamic";

// Download do backup de Recuperação (spec 147). Só leitura, só para quem ligou a área (os demais recebem 404), e nunca
// vindo de outro site. O log de falhas não leva o conteúdo do arquivo.
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const rejection = await rejectWithoutModule("RECOVERY");

  if (rejection) {
    return rejection;
  }

  const backup = await exportRecoveryBackup().catch((error: unknown) => {
    console.error("Falha ao exportar Recuperação.", error instanceof Error ? error.name : "erro");
    return null;
  });

  if (!backup) {
    return Response.json({ message: "Não foi possível ler os dados para o backup." }, { status: 503 });
  }

  return new Response(JSON.stringify(backup), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${recoveryBackupFileName(new Date(backup.exportedAt))}"`,
      "cache-control": "no-store",
    },
  });
}
