import { rejectWithoutModule } from "@/modules/access/application/module-access";
import { exportBackup } from "@/modules/backup/application/backup";
import { requestedGroups } from "@/modules/backup/domain/backup-groups";
import { BACKUP_GROUPS, backupFileName } from "@/modules/backup/domain/backup-format";

export const dynamic = "force-dynamic";

// Download do backup completo (spec 042). Só leitura; a navegação vinda de
// outro site é recusada para nenhuma página alheia disparar o download.
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ message: "Origem não permitida." }, { status: 403 });
  }

  const unauthorized = await rejectWithoutModule("INVESTMENTS");

  if (unauthorized) {
    return unauthorized;
  }

  // `?grupos=` traz só algumas partes da área (spec 145).
  const groups = requestedGroups(BACKUP_GROUPS, request.url);

  if (groups === null) {
    return Response.json({ message: "O pedido traz uma parte que esta área não tem." }, { status: 400 });
  }

  const backup = await exportBackup(new Date(), groups).catch(() => null);

  if (!backup) {
    return Response.json({ message: "Não foi possível ler os dados para o backup." }, { status: 503 });
  }

  return new Response(JSON.stringify(backup), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${backupFileName(new Date(backup.exportedAt))}"`,
      "cache-control": "no-store",
    },
  });
}
