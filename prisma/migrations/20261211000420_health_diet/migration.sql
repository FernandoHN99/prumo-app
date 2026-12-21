-- Saúde: Dieta (spec 137): área com concessão própria (`DIET`), dietas com macros por item, check-ins, fotos,
-- fases e eventos. Sem dado do usuário nesta migração.

-- CreateEnum
CREATE TYPE "DietPhaseKind" AS ENUM ('BULKING', 'CUTTING', 'MAINTENANCE', 'RECOMPOSITION', 'TRANSITION');

-- CreateEnum
CREATE TYPE "DietPlanKind" AS ENUM ('PLAN', 'REFEED');

-- CreateEnum
CREATE TYPE "DietUnit" AS ENUM ('G', 'ML', 'UNIT');

-- CreateEnum
CREATE TYPE "NutritionSource" AS ENUM ('TACO', 'TBCA', 'USDA', 'OPEN_FOOD_FACTS', 'LABEL', 'PROFESSIONAL', 'MANUAL');

-- CreateEnum
CREATE TYPE "DietCheckInKind" AS ENUM ('INITIAL', 'FULL', 'PARTIAL');

-- CreateEnum
CREATE TYPE "DietPose" AS ENUM ('FRONT', 'LEFT', 'BACK', 'RIGHT', 'OTHER');

-- CreateEnum
CREATE TYPE "DietEventCategory" AS ENUM ('HEALTH', 'INJURY', 'TRAVEL', 'FAMILY', 'SOCIAL', 'OTHER');

-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'DIET';

-- CreateTable
CREATE TABLE "diet_phases" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "DietPhaseKind" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_phases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_plans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "normalized_label" TEXT NOT NULL,
    "title" TEXT,
    "kind" "DietPlanKind" NOT NULL DEFAULT 'PLAN',
    "professional" TEXT,
    "received_on" DATE,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "day_structure" TEXT,
    "cycle" TEXT,
    "water_liters" DECIMAL(4,1),
    "notes" TEXT,
    "source_text" TEXT,
    "file_key" TEXT,
    "file_name" TEXT,
    "file_bytes" INTEGER,
    "file_content_type" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_day_types" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "days_per_cycle" INTEGER,
    "position" INTEGER NOT NULL,

    CONSTRAINT "diet_day_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_meals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,

    CONSTRAINT "diet_meals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_meal_items" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "meal_id" UUID NOT NULL,
    "day_type_id" UUID,
    "position" INTEGER NOT NULL,
    "food" TEXT NOT NULL,
    "quantity" DECIMAL(9,2),
    "unit" "DietUnit",
    "alternatives" TEXT,
    "raw_text" TEXT,
    "kcal" DECIMAL(8,2),
    "protein_g" DECIMAL(8,2),
    "carbs_g" DECIMAL(8,2),
    "fat_g" DECIMAL(8,2),
    "reference_source" "NutritionSource",
    "reference_name" TEXT,

    CONSTRAINT "diet_meal_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_adjustments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_check_ins" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" "DietCheckInKind" NOT NULL DEFAULT 'FULL',
    "weight_kg" DECIMAL(5,2),
    "weight_approx" BOOLEAN NOT NULL DEFAULT false,
    "adherence" DECIMAL(3,1),
    "adherence_text" TEXT,
    "free_meals" TEXT,
    "hunger" JSONB,
    "digestion" TEXT,
    "sleep" TEXT,
    "gut" TEXT,
    "training" TEXT,
    "extra" TEXT,
    "coach_feedback" TEXT,
    "next_check_in_on" DATE,
    "cardio" TEXT,
    "free_meal_rule" TEXT,
    "notes" TEXT,
    "report" TEXT,
    "resulting_plan_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_photos" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "check_in_id" UUID,
    "taken_on" DATE NOT NULL,
    "pose" "DietPose" NOT NULL,
    "fasted" BOOLEAN,
    "file_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "end_date" DATE,
    "category" "DietEventCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "diet_phases_user_id_start_date_idx" ON "diet_phases"("user_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "diet_phases_id_user_id_key" ON "diet_phases"("id", "user_id");

-- CreateIndex
CREATE INDEX "diet_plans_user_id_start_date_idx" ON "diet_plans"("user_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "diet_plans_user_id_normalized_label_key" ON "diet_plans"("user_id", "normalized_label");

-- CreateIndex
CREATE UNIQUE INDEX "diet_plans_id_user_id_key" ON "diet_plans"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_day_types_id_user_id_key" ON "diet_day_types"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_day_types_plan_id_position_key" ON "diet_day_types"("plan_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "diet_meals_id_user_id_key" ON "diet_meals"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_meals_plan_id_position_key" ON "diet_meals"("plan_id", "position");

-- CreateIndex
CREATE INDEX "diet_meal_items_user_id_plan_id_idx" ON "diet_meal_items"("user_id", "plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_meal_items_id_user_id_key" ON "diet_meal_items"("id", "user_id");

-- CreateIndex
CREATE INDEX "diet_adjustments_user_id_plan_id_date_idx" ON "diet_adjustments"("user_id", "plan_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "diet_adjustments_id_user_id_key" ON "diet_adjustments"("id", "user_id");

-- CreateIndex
CREATE INDEX "diet_check_ins_user_id_date_idx" ON "diet_check_ins"("user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "diet_check_ins_id_user_id_key" ON "diet_check_ins"("id", "user_id");

-- CreateIndex
CREATE INDEX "diet_photos_user_id_taken_on_idx" ON "diet_photos"("user_id", "taken_on");

-- CreateIndex
CREATE UNIQUE INDEX "diet_photos_id_user_id_key" ON "diet_photos"("id", "user_id");

-- CreateIndex
CREATE INDEX "diet_events_user_id_date_idx" ON "diet_events"("user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "diet_events_id_user_id_key" ON "diet_events"("id", "user_id");

-- AddForeignKey
ALTER TABLE "diet_phases" ADD CONSTRAINT "diet_phases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_day_types" ADD CONSTRAINT "diet_day_types_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_day_types" ADD CONSTRAINT "diet_day_types_plan_id_user_id_fkey" FOREIGN KEY ("plan_id", "user_id") REFERENCES "diet_plans"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_plan_id_user_id_fkey" FOREIGN KEY ("plan_id", "user_id") REFERENCES "diet_plans"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_plan_id_user_id_fkey" FOREIGN KEY ("plan_id", "user_id") REFERENCES "diet_plans"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_meal_id_user_id_fkey" FOREIGN KEY ("meal_id", "user_id") REFERENCES "diet_meals"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_day_type_id_user_id_fkey" FOREIGN KEY ("day_type_id", "user_id") REFERENCES "diet_day_types"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_adjustments" ADD CONSTRAINT "diet_adjustments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_adjustments" ADD CONSTRAINT "diet_adjustments_plan_id_user_id_fkey" FOREIGN KEY ("plan_id", "user_id") REFERENCES "diet_plans"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_check_ins" ADD CONSTRAINT "diet_check_ins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_check_ins" ADD CONSTRAINT "diet_check_ins_resulting_plan_id_user_id_fkey" FOREIGN KEY ("resulting_plan_id", "user_id") REFERENCES "diet_plans"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_photos" ADD CONSTRAINT "diet_photos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_photos" ADD CONSTRAINT "diet_photos_check_in_id_user_id_fkey" FOREIGN KEY ("check_in_id", "user_id") REFERENCES "diet_check_ins"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_events" ADD CONSTRAINT "diet_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Regras da Dieta no banco (spec 137). A não sobreposição das fases, o rótulo único sem caixa e acento e a ordem das
-- datas entre dietas ficam na aplicação.
ALTER TABLE "diet_phases" ADD CONSTRAINT "diet_phases_name_check" CHECK (length(btrim("name")) > 0 AND length("name") <= 60);
ALTER TABLE "diet_phases" ADD CONSTRAINT "diet_phases_dates_check" CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "diet_phases" ADD CONSTRAINT "diet_phases_notes_check" CHECK ("notes" IS NULL OR length("notes") <= 2000);

ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_label_check" CHECK (
  length(btrim("label")) > 0 AND length("label") <= 30 AND length(btrim("normalized_label")) > 0
);
ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_dates_check" CHECK ("end_date" IS NULL OR "end_date" >= "start_date");
ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_water_check" CHECK ("water_liters" IS NULL OR ("water_liters" >= 0 AND "water_liters" <= 20));
ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_texts_check" CHECK (
  ("title" IS NULL OR length("title") <= 120) AND ("professional" IS NULL OR length("professional") <= 120)
  AND ("day_structure" IS NULL OR length("day_structure") <= 120) AND ("cycle" IS NULL OR length("cycle") <= 500)
  AND ("notes" IS NULL OR length("notes") <= 4000) AND ("source_text" IS NULL OR length("source_text") <= 100000)
);
ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_file_check" CHECK (
  ("file_key" IS NULL AND "file_name" IS NULL AND "file_bytes" IS NULL AND "file_content_type" IS NULL)
  OR ("file_key" IS NOT NULL AND "file_bytes" > 0 AND "file_bytes" <= 10485760 AND "file_content_type" = 'application/pdf')
);

ALTER TABLE "diet_day_types" ADD CONSTRAINT "diet_day_types_check" CHECK (
  length(btrim("label")) > 0 AND length("label") <= 40 AND "position" >= 0
  AND ("days_per_cycle" IS NULL OR ("days_per_cycle" >= 1 AND "days_per_cycle" <= 31))
);

ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_check" CHECK (
  length(btrim("name")) > 0 AND length("name") <= 60 AND "position" >= 0 AND ("notes" IS NULL OR length("notes") <= 1000)
);

ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_food_check" CHECK (
  length(btrim("food")) > 0 AND length("food") <= 200 AND "position" >= 0
  AND ("alternatives" IS NULL OR length("alternatives") <= 500) AND ("raw_text" IS NULL OR length("raw_text") <= 500)
  AND ("reference_name" IS NULL OR length("reference_name") <= 200)
);
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_numbers_check" CHECK (
  ("quantity" IS NULL OR ("quantity" > 0 AND "quantity" <= 100000))
  AND ("kcal" IS NULL OR ("kcal" >= 0 AND "kcal" <= 20000))
  AND ("protein_g" IS NULL OR ("protein_g" >= 0 AND "protein_g" <= 5000))
  AND ("carbs_g" IS NULL OR ("carbs_g" >= 0 AND "carbs_g" <= 5000))
  AND ("fat_g" IS NULL OR ("fat_g" >= 0 AND "fat_g" <= 5000))
);

ALTER TABLE "diet_adjustments" ADD CONSTRAINT "diet_adjustments_check" CHECK (
  length(btrim("kind")) > 0 AND length("kind") <= 40 AND length(btrim("description")) > 0 AND length("description") <= 2000
);

ALTER TABLE "diet_check_ins" ADD CONSTRAINT "diet_check_ins_numbers_check" CHECK (
  ("weight_kg" IS NULL OR ("weight_kg" >= 20 AND "weight_kg" <= 400))
  AND ("adherence" IS NULL OR ("adherence" >= 0 AND "adherence" <= 10))
);

ALTER TABLE "diet_photos" ADD CONSTRAINT "diet_photos_file_check" CHECK (
  length(btrim("file_key")) > 0 AND "bytes" > 0 AND "bytes" <= 15728640
  AND "content_type" IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')
  AND ("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0)
  AND ("notes" IS NULL OR length("notes") <= 500)
);

ALTER TABLE "diet_events" ADD CONSTRAINT "diet_events_check" CHECK (
  length(btrim("description")) > 0 AND length("description") <= 280 AND ("end_date" IS NULL OR "end_date" >= "date")
);

-- Marca de mudança por usuário (spec 122): toda tabela nova com `user_id` ganha o gatilho.
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_phases" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_plans" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_day_types" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_meals" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_meal_items" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_adjustments" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_check_ins" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_photos" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_events" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
