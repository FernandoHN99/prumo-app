import type { AppModule } from "@/generated/prisma/enums";
import { getUserDb } from "@/lib/user-db";
import type { BackupFileTotal } from "@/modules/backup/domain/backup-files";

/**
 * Quantas fotos e PDFs a exportação leva e o tamanho deles (spec 145), pelos dados guardados, sem abrir o armazenamento. Só
 * das áreas ligadas; vazio se não for possível ler.
 */
export async function listBackupFileTotals(modules: readonly AppModule[]): Promise<BackupFileTotal[]> {
  const prisma = await getUserDb();
  if (!prisma) return [];

  const diet = modules.includes("DIET");
  const [photos, plans, documents] = await Promise.all([
    diet ? prisma.dietPhoto.findMany({ select: { bytes: true } }) : [],
    diet ? prisma.dietPlan.findMany({ where: { fileName: { not: null } }, select: { fileBytes: true } }) : [],
    modules.includes("INCOME") ? prisma.incomeDocument.findMany({ select: { sizeBytes: true } }) : [],
  ]).catch(() => [[], [], []] as const);
  const sum = (sizes: (number | null)[]) => sizes.reduce<number>((total, size) => total + (size ?? 0), 0);

  return [
    { area: "diet" as const, table: "dietPhotos", count: photos.length, bytes: sum(photos.map((row) => row.bytes)) },
    { area: "diet" as const, table: "dietPlans", count: plans.length, bytes: sum(plans.map((row) => row.fileBytes)) },
    { area: "income" as const, table: "incomeDocuments", count: documents.length, bytes: sum(documents.map((row) => row.sizeBytes)) },
  ].filter(({ count }) => count > 0);
}
