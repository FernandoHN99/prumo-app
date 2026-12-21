-- Desfazer das alterações de uma competência, no banco (spec 117). Antes ficava na memória do
-- processo. Dado operacional de dez minutos, fora do backup e do MCP.

-- CreateTable
CREATE TABLE "portfolio_undo_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "entry" JSONB NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portfolio_undo_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "portfolio_undo_entries_user_id_idx" ON "portfolio_undo_entries"("user_id");

-- CreateIndex
CREATE INDEX "portfolio_undo_entries_expires_at_idx" ON "portfolio_undo_entries"("expires_at");

-- AddForeignKey
ALTER TABLE "portfolio_undo_entries" ADD CONSTRAINT "portfolio_undo_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
