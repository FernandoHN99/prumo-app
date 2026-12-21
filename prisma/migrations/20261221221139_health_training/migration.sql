-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'TRAINING';

-- CreateTable
CREATE TABLE "training_days" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "total_kcal" INTEGER NOT NULL,
    "active_kcal" INTEGER NOT NULL,
    "resting_kcal" INTEGER NOT NULL,
    "steps" INTEGER,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "training_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_activities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "external_id" TEXT NOT NULL,
    "type_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "date" DATE NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "distance_meters" INTEGER,
    "kcal" INTEGER,
    "avg_heart_rate" INTEGER,
    "max_heart_rate" INTEGER,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "training_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "training_days_user_id_date_key" ON "training_days"("user_id", "date");

-- CreateIndex
CREATE INDEX "training_activities_user_id_date_idx" ON "training_activities"("user_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "training_activities_user_id_external_id_key" ON "training_activities"("user_id", "external_id");

-- AddForeignKey
ALTER TABLE "training_days" ADD CONSTRAINT "training_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_activities" ADD CONSTRAINT "training_activities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Spec 122: a tela aberta se atualiza quando a sincronização grava.
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "training_days" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "training_activities" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();

ALTER TABLE "training_days" ADD CONSTRAINT "training_days_kcal_check" CHECK ("total_kcal" >= 0 AND "active_kcal" >= 0 AND "resting_kcal" >= 0);
ALTER TABLE "training_activities" ADD CONSTRAINT "training_activities_duration_check" CHECK ("duration_seconds" >= 0);
