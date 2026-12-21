-- CreateTable
CREATE TABLE "backup_import_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "area" TEXT NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "exported_at" TIMESTAMPTZ(3) NOT NULL,
    "format_version" INTEGER NOT NULL,

    CONSTRAINT "backup_import_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "backup_import_logs_user_id_imported_at_idx" ON "backup_import_logs"("user_id", "imported_at");

-- AddForeignKey
ALTER TABLE "backup_import_logs" ADD CONSTRAINT "backup_import_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Histórico anterior: cada restauração da carteira já registrada em data_imports vira uma importação de Investimentos.
INSERT INTO "backup_import_logs" ("id", "user_id", "group_id", "area", "imported_at", "exported_at", "format_version")
SELECT gen_random_uuid(), "user_id", "id", 'investments', "imported_at", "exported_at", "format_version" FROM "data_imports";
