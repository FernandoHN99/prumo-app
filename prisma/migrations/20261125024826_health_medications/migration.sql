-- CreateEnum
CREATE TYPE "DoseUnit" AS ENUM ('MG', 'MCG', 'G', 'ML', 'DROPS', 'UNITS');

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'HEALTH';

-- CreateTable
CREATE TABLE "medications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "default_dose" DECIMAL(9,3) NOT NULL,
    "unit" "DoseUnit" NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "medications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medication_doses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "medication_id" UUID NOT NULL,
    "taken_at" TIMESTAMPTZ(3) NOT NULL,
    "amount" DECIMAL(9,3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "medication_doses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "medications_user_id_normalized_name_key" ON "medications"("user_id", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "medications_id_user_id_key" ON "medications"("id", "user_id");

-- CreateIndex
CREATE INDEX "medication_doses_user_id_medication_id_taken_at_idx" ON "medication_doses"("user_id", "medication_id", "taken_at");

-- CreateIndex
CREATE UNIQUE INDEX "medication_doses_id_user_id_key" ON "medication_doses"("id", "user_id");

-- AddForeignKey
ALTER TABLE "medications" ADD CONSTRAINT "medications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_doses" ADD CONSTRAINT "medication_doses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_doses" ADD CONSTRAINT "medication_doses_medication_id_user_id_fkey" FOREIGN KEY ("medication_id", "user_id") REFERENCES "medications"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- Regras da Saúde no banco (spec 120): dose padrão e dose de cada registro positivas e até 99999, nome e nome
-- normalizado não vazios, motivo de até 280 caracteres. A unidade fixa depois da primeira dose, o nome único sem
-- caixa e acento e a data futura ficam na aplicação.
ALTER TABLE "medications" ADD CONSTRAINT "medications_default_dose_range" CHECK (
  "default_dose" > 0 AND "default_dose" <= 99999
);

ALTER TABLE "medications" ADD CONSTRAINT "medications_name_not_blank" CHECK (
  length(btrim("name")) > 0 AND length("name") <= 60 AND length(btrim("normalized_name")) > 0
);

ALTER TABLE "medication_doses" ADD CONSTRAINT "medication_doses_amount_range" CHECK (
  "amount" > 0 AND "amount" <= 99999
);

ALTER TABLE "medication_doses" ADD CONSTRAINT "medication_doses_reason_length" CHECK (
  "reason" IS NULL OR length("reason") <= 280
);
