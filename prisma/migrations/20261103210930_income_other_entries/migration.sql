-- Spec 100: outras entradas do mês (FGTS, reembolso, venda...), fora do holerite.

-- CreateEnum
CREATE TYPE "IncomeEntryKind" AS ENUM ('FGTS_BIRTHDAY', 'REIMBURSEMENT', 'SALE', 'GIFT', 'OTHER');

-- CreateTable
CREATE TABLE "income_entries" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "income_month_id" UUID NOT NULL,
    "kind" "IncomeEntryKind" NOT NULL DEFAULT 'OTHER',
    "label" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "income_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "income_entries_income_month_id_idx" ON "income_entries"("income_month_id");

-- CreateIndex
CREATE UNIQUE INDEX "income_entries_id_user_id_key" ON "income_entries"("id", "user_id");

-- AddForeignKey
ALTER TABLE "income_entries" ADD CONSTRAINT "income_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_entries" ADD CONSTRAINT "income_entries_income_month_id_user_id_fkey" FOREIGN KEY ("income_month_id", "user_id") REFERENCES "income_months"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regra que o Prisma não declara: a entrada tem sempre valor positivo (a saída
-- negativa continua sendo do Cartão, PIX e VA/VR gasto, spec 099).
ALTER TABLE "income_entries" ADD CONSTRAINT "income_entries_amount_positive" CHECK ("amount" > 0);
