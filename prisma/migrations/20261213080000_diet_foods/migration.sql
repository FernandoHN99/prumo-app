-- CreateTable
CREATE TABLE "diet_foods" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "source" "NutritionSource" NOT NULL,
    "source_code" TEXT,
    "source_name" TEXT NOT NULL,
    "kcal" DECIMAL(8,2) NOT NULL,
    "protein_g" DECIMAL(8,2) NOT NULL,
    "carbs_g" DECIMAL(8,2) NOT NULL,
    "fat_g" DECIMAL(8,2) NOT NULL,
    "grams_per_unit" DECIMAL(9,3),
    "grams_per_ml" DECIMAL(6,3),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diet_foods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_item_foods" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "food_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "grams" DECIMAL(9,2) NOT NULL,

    CONSTRAINT "diet_item_foods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "diet_foods_user_id_normalized_name_key" ON "diet_foods"("user_id", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "diet_foods_user_id_source_source_code_key" ON "diet_foods"("user_id", "source", "source_code");

-- CreateIndex
CREATE UNIQUE INDEX "diet_foods_id_user_id_key" ON "diet_foods"("id", "user_id");

-- CreateIndex
CREATE INDEX "diet_item_foods_user_id_food_id_idx" ON "diet_item_foods"("user_id", "food_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_item_foods_id_user_id_key" ON "diet_item_foods"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "diet_item_foods_item_id_position_key" ON "diet_item_foods"("item_id", "position");

-- AddForeignKey
ALTER TABLE "diet_foods" ADD CONSTRAINT "diet_foods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_item_foods" ADD CONSTRAINT "diet_item_foods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_item_foods" ADD CONSTRAINT "diet_item_foods_item_id_user_id_fkey" FOREIGN KEY ("item_id", "user_id") REFERENCES "diet_meal_items"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diet_item_foods" ADD CONSTRAINT "diet_item_foods_food_id_user_id_fkey" FOREIGN KEY ("food_id", "user_id") REFERENCES "diet_foods"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- Regras do cadastro de alimentos (spec 139).
ALTER TABLE "diet_foods" ADD CONSTRAINT "diet_foods_texts_check" CHECK (
  length(btrim("name")) > 0 AND length("name") <= 120 AND length(btrim("normalized_name")) > 0
  AND length(btrim("source_name")) > 0 AND length("source_name") <= 160
  AND ("source_code" IS NULL OR (length(btrim("source_code")) > 0 AND length("source_code") <= 40))
  AND ("notes" IS NULL OR length("notes") <= 500)
  AND ("source" NOT IN ('TACO', 'TBCA', 'USDA', 'OPEN_FOOD_FACTS') OR "source_code" IS NOT NULL)
);
ALTER TABLE "diet_foods" ADD CONSTRAINT "diet_foods_numbers_check" CHECK (
  "kcal" >= 0 AND "kcal" <= 900 AND "protein_g" >= 0 AND "carbs_g" >= 0 AND "fat_g" >= 0
  AND "protein_g" + "carbs_g" + "fat_g" <= 102
  AND ("grams_per_unit" IS NULL OR "grams_per_unit" > 0) AND ("grams_per_ml" IS NULL OR "grams_per_ml" > 0)
);
ALTER TABLE "diet_item_foods" ADD CONSTRAINT "diet_item_foods_check" CHECK ("position" >= 0 AND "grams" > 0 AND "grams" <= 100000);

CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_foods" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "diet_item_foods" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
