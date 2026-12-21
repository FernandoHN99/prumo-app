-- Dieta (spec 137, revisão de 2026-12-11): o check-in guarda só o relato no formato pedido pelo profissional, e o
-- retorno do profissional (feedback, aeróbio, refeição livre combinada e próximo check-in) passa para a dieta que ele
-- passou depois do check-in. A dieta e os eventos de um check-in são os das datas do período (até o próximo).

-- Orientações do profissional na dieta.
ALTER TABLE "diet_plans"
  ADD COLUMN "coach_feedback" TEXT,
  ADD COLUMN "cardio" TEXT,
  ADD COLUMN "free_meal_rule" TEXT,
  ADD COLUMN "next_check_in_on" DATE;

UPDATE "diet_plans" AS p
SET "coach_feedback" = c."coach_feedback",
    "cardio" = c."cardio",
    "free_meal_rule" = c."free_meal_rule",
    "next_check_in_on" = c."next_check_in_on"
FROM "diet_check_ins" AS c
WHERE c."resulting_plan_id" = p."id" AND c."user_id" = p."user_id";

ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_guidance_check" CHECK (
  ("coach_feedback" IS NULL OR length("coach_feedback") <= 4000)
  AND ("cardio" IS NULL OR length("cardio") <= 4000)
  AND ("free_meal_rule" IS NULL OR length("free_meal_rule") <= 4000)
);

-- O check-in: nota da dieta e dos treinos (a de treino é opcional) e a explicação de quando não foi 10.
ALTER TABLE "diet_check_ins" RENAME COLUMN "adherence" TO "adherence_diet";
ALTER TABLE "diet_check_ins"
  ADD COLUMN "adherence_training" DECIMAL(3,1),
  ADD COLUMN "adherence_note" TEXT;

ALTER TABLE "diet_check_ins" ADD CONSTRAINT "diet_check_ins_report_check" CHECK (
  ("adherence_training" IS NULL OR ("adherence_training" >= 0 AND "adherence_training" <= 10))
  AND ("adherence_note" IS NULL OR length("adherence_note") <= 4000)
);

ALTER TABLE "diet_check_ins" DROP CONSTRAINT "diet_check_ins_resulting_plan_id_user_id_fkey";
ALTER TABLE "diet_check_ins"
  DROP COLUMN "kind",
  DROP COLUMN "adherence_text",
  DROP COLUMN "coach_feedback",
  DROP COLUMN "next_check_in_on",
  DROP COLUMN "cardio",
  DROP COLUMN "free_meal_rule",
  DROP COLUMN "notes",
  DROP COLUMN "resulting_plan_id";

DROP TYPE "DietCheckInKind";
