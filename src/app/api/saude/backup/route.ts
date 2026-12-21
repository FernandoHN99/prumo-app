import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { exportHealthBackup } from "@/modules/health/application/health-backup";
import { healthBackupFileName } from "@/modules/health/domain/health-backup-format";

export const dynamic = "force-dynamic";

// Download do backup de Saúde (spec 120). Só leitura, só para quem ligou a área (os demais recebem 404), e nunca
// vindo de outro site. O log de falhas não leva o conteúdo do arquivo.
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const rejection = await rejectWithoutModule("HEALTH");

  if (rejection) {
    return rejection;
  }

  const backup = await exportHealthBackup().catch((error: unknown) => {
    console.error("Falha ao exportar Saúde.", error instanceof Error ? error.name : "erro");
    return null;
  });

  if (!backup) {
    return Response.json({ message: "Não foi possível ler os dados para o backup." }, { status: 503 });
  }

  return new Response(JSON.stringify(backup), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${healthBackupFileName(new Date(backup.exportedAt))}"`,
      "cache-control": "no-store",
    },
  });
}
