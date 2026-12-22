import { getUserDb } from "@/lib/user-db";
import { groupImports, type ImportGroup } from "@/modules/backup/domain/import-history";

// Histórico de importações de backup, mostrado no card de backup da Configuração
// (spec 112). Cada restauração de uma área grava uma linha em `backup_import_logs`,
// e as áreas de uma mesma importação do arquivo dividem o `groupId`. As de antes
// (só a carteira, em `data_imports`) foram copiadas para lá pela migração.

// Folga sobre as 12 importações mostradas: cada uma tem uma linha por área restaurada.
const ROW_LIMIT = 60;

/** As importações mais recentes do usuário, da mais nova para a mais antiga; vazio se não for possível ler. */
export async function listBackupImports(): Promise<ImportGroup[]> {
  const prisma = await getUserDb();

  if (!prisma) {
    return [];
  }

  const rows = await prisma.backupImportLog
    .findMany({
      orderBy: { importedAt: "desc" },
      take: ROW_LIMIT,
      select: { groupId: true, area: true, importedAt: true, exportedAt: true, formatVersion: true, groups: true },
    })
    .catch(() => []);

  return groupImports(rows);
}
