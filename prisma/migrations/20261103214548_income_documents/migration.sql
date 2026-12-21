-- Spec 103: PDFs anexados aos meses de Recebimentos (o arquivo fica no armazenamento privado).

-- CreateTable
CREATE TABLE "income_documents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "income_month_id" UUID,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storage" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "income_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "income_documents_income_month_id_idx" ON "income_documents"("income_month_id");

-- CreateIndex
CREATE UNIQUE INDEX "income_documents_user_id_sha256_key" ON "income_documents"("user_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "income_documents_id_user_id_key" ON "income_documents"("id", "user_id");

-- AddForeignKey
ALTER TABLE "income_documents" ADD CONSTRAINT "income_documents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_documents" ADD CONSTRAINT "income_documents_income_month_id_user_id_fkey" FOREIGN KEY ("income_month_id", "user_id") REFERENCES "income_months"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regra que o Prisma não declara: o PDF tem até 2 MB (o limite da leitura do holerite).
ALTER TABLE "income_documents" ADD CONSTRAINT "income_documents_size_range" CHECK ("size_bytes" > 0 AND "size_bytes" <= 2097152);
