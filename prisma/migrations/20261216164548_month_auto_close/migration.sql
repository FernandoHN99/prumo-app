-- Fechamento e criação automáticos da competência (spec 141).
ALTER TABLE "portfolio_months" ADD COLUMN     "auto_created_at" TIMESTAMPTZ(3),
ADD COLUMN     "closed_at" TIMESTAMPTZ(3),
ADD COLUMN     "creation_notice_seen_at" TIMESTAMPTZ(3);

-- Conta como fechado alguma vez: todo mês já fechado e todo rascunho que tem um mês depois dele (a virada fecha os
-- anteriores, então esse rascunho foi reaberto à mão e continua aberto). O rascunho que é o último mês da conta fica
-- sem a data: se já passou, o job o fecha pelo último dia e cria os meses seguintes.
UPDATE "portfolio_months" AS "m"
SET "closed_at" = CURRENT_TIMESTAMP
WHERE "m"."status" <> 'DRAFT'
   OR EXISTS (
     SELECT 1 FROM "portfolio_months" AS "later"
     WHERE "later"."user_id" = "m"."user_id" AND "later"."reference_date" > "m"."reference_date"
   );
