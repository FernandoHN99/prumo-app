import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { exportDietBackup } from "@/modules/diet/application/diet-backup";
import { requestedGroups } from "@/modules/backup/domain/backup-groups";
import { DIET_BACKUP_GROUPS, dietBackupFileName } from "@/modules/diet/domain/diet-backup-format";

export const dynamic = "force-dynamic";

// Download do backup da Dieta (spec 137). Só leitura, só para quem ligou a área (os demais recebem 404), e nunca
// vindo de outro site. O log de falhas não leva o conteúdo do arquivo.
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const rejection = await rejectWithoutModule("DIET");

  if (rejection) {
    return rejection;
  }

  // `?grupos=` traz só algumas partes da área (spec 145).
  const groups = requestedGroups(DIET_BACKUP_GROUPS, request.url);

  if (groups === null) {
    return Response.json({ message: "O pedido traz uma parte que esta área não tem." }, { status: 400 });
  }

  const backup = await exportDietBackup(new Date(), groups).catch((error: unknown) => {
    console.error("Falha ao exportar a Dieta.", error instanceof Error ? error.name : "erro");
    return null;
  });

  if (!backup) {
    return Response.json({ message: "Não foi possível ler os dados para o backup." }, { status: 503 });
  }

  return new Response(JSON.stringify(backup), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${dietBackupFileName(new Date(backup.exportedAt))}"`,
      "cache-control": "no-store",
    },
  });
}
