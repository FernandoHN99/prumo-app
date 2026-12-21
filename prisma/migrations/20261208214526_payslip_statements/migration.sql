-- CreateEnum
CREATE TYPE "PayslipColumn" AS ENUM ('EARNING', 'DEDUCTION', 'INFORMATIVE');

-- CreateTable
CREATE TABLE "income_statements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "income_month_id" UUID NOT NULL,
    "employer" TEXT,
    "reference" TEXT,
    "payment_date" DATE,
    "earnings_total" DECIMAL(12,2),
    "deductions_total" DECIMAL(12,2),
    "net_total" DECIMAL(12,2),
    "source_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "income_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "income_statement_lines" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "statement_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "code" TEXT,
    "description" TEXT NOT NULL,
    "quantity" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "column_kind" "PayslipColumn" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "income_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "income_statements_income_month_id_idx" ON "income_statements"("income_month_id");

-- CreateIndex
CREATE INDEX "income_statements_user_id_idx" ON "income_statements"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "income_statements_id_user_id_key" ON "income_statements"("id", "user_id");

-- CreateIndex
CREATE INDEX "income_statement_lines_statement_id_idx" ON "income_statement_lines"("statement_id");

-- CreateIndex
CREATE INDEX "income_statement_lines_user_id_idx" ON "income_statement_lines"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "income_statement_lines_id_user_id_key" ON "income_statement_lines"("id", "user_id");

-- AddForeignKey
ALTER TABLE "income_statements" ADD CONSTRAINT "income_statements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_statements" ADD CONSTRAINT "income_statements_income_month_id_user_id_fkey" FOREIGN KEY ("income_month_id", "user_id") REFERENCES "income_months"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_statement_lines" ADD CONSTRAINT "income_statement_lines_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_statement_lines" ADD CONSTRAINT "income_statement_lines_statement_id_user_id_fkey" FOREIGN KEY ("statement_id", "user_id") REFERENCES "income_statements"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- As tabelas novas também sobem a marca de mudança do usuário (spec 122).
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "income_statements" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "income_statement_lines" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
