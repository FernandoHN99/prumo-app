import { z } from "zod";

import type { AppModule } from "@/generated/prisma/enums";
import type { BackupFileArea } from "@/modules/backup/domain/backup-files";
import { missingDietFiles, storeDietBackupFile } from "@/modules/diet/application/diet-backup";
import { missingIncomeFiles, storeIncomeBackupFile } from "@/modules/income/application/income-backup";

// Os arquivos do backup na volta (spec 138): antes de restaurar uma área, o navegador pergunta quais fotos e PDFs não estão
// guardados nesta conta e envia só esses, um por pedido (o limite de corpo das funções é de 4,5 MB). Cada área confere a
// concessão, o tipo pelos bytes e monta o caminho com o usuário da sessão: nada do arquivo do backup vira caminho.

export const FILE_AREA_MODULES: Record<BackupFileArea, AppModule> = { diet: "DIET", income: "INCOME" };

const fileRef = z.object({ kind: z.enum(["photo", "plan", "document"]), id: z.string().uuid().transform((value) => value.toLowerCase()), contentType: z.string().max(60), bytes: z.number().int().positive() });

export const backupFilesRequest = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("check"), area: z.enum(["diet", "income"]), files: z.array(fileRef).max(5_000) }),
  z.object({ mode: z.literal("store"), area: z.enum(["diet", "income"]), kind: fileRef.shape.kind, id: fileRef.shape.id, data: z.string().min(4).max(21_000_000) }),
]);

export type BackupFileToCheck = z.infer<typeof fileRef>;

/** Ids dos arquivos que faltam nesta conta, ou que estão com outro tamanho. */
export function missingBackupFiles(area: BackupFileArea, files: readonly BackupFileToCheck[]): Promise<string[]> {
  return area === "diet" ? missingDietFiles(files) : missingIncomeFiles(files);
}

export function storeBackupFile(area: BackupFileArea, kind: BackupFileToCheck["kind"], id: string, bytes: Uint8Array): Promise<void> {
  return area === "diet" ? storeDietBackupFile(kind, id, bytes) : storeIncomeBackupFile(kind, id, bytes);
}
