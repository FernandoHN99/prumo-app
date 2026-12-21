import path from "node:path";

import { StorageError, type FileStorage } from "@/modules/documents/domain/storage";
import { DiskStorage } from "@/modules/documents/infrastructure/storage/disk";
import { R2Storage } from "@/modules/documents/infrastructure/storage/r2";

// Escolhe o armazenamento pela configuração (spec 103). `DOCUMENT_STORAGE_DIR`
// manda guardar numa pasta local, mesmo com o R2 configurado: é o desvio dos testes
// e dos servidores de teste, que nunca devem escrever no bucket de verdade. Sem ele,
// R2 quando as quatro variáveis existem; em desenvolvimento, uma pasta local; em
// produção sem R2, nenhum (o PDF é lido mas não guardado).

const R2_VARIABLES = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;

export function getFileStorage(env: Record<string, string | undefined> = process.env): FileStorage | null {
  const override = env.DOCUMENT_STORAGE_DIR?.trim();

  if (override) {
    return new DiskStorage(override);
  }

  const present = R2_VARIABLES.filter((name) => env[name]?.trim());

  if (present.length === R2_VARIABLES.length) {
    return new R2Storage({
      accountId: env.R2_ACCOUNT_ID!.trim(),
      accessKeyId: env.R2_ACCESS_KEY_ID!.trim(),
      secretAccessKey: env.R2_SECRET_ACCESS_KEY!.trim(),
      bucket: env.R2_BUCKET!.trim(),
      endpoint: env.R2_ENDPOINT,
    });
  }

  if (present.length > 0) {
    throw new StorageError(`A configuração do R2 está incompleta: faltam ${R2_VARIABLES.filter((name) => !present.includes(name)).join(", ")}.`);
  }

  return env.NODE_ENV === "production" ? null : new DiskStorage(path.join(process.cwd(), ".data", "documents"));
}
