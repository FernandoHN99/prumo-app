-- AlterEnum
ALTER TYPE "AppModule" ADD VALUE 'RECOVERY';

-- AlterTable
ALTER TABLE "training_activities" ADD COLUMN     "zone1_seconds" INTEGER,
ADD COLUMN     "zone2_seconds" INTEGER,
ADD COLUMN     "zone3_seconds" INTEGER,
ADD COLUMN     "zone4_seconds" INTEGER,
ADD COLUMN     "zone5_seconds" INTEGER;

-- CreateTable
CREATE TABLE "training_heart_zones" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "zone1_floor" INTEGER NOT NULL,
    "zone2_floor" INTEGER NOT NULL,
    "zone3_floor" INTEGER NOT NULL,
    "zone4_floor" INTEGER NOT NULL,
    "zone5_floor" INTEGER NOT NULL,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "training_heart_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recovery_days" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "sleep_seconds" INTEGER,
    "sleep_score" INTEGER,
    "hrv_ms" INTEGER,
    "hrv_low_ms" INTEGER,
    "hrv_high_ms" INTEGER,
    "resting_heart_rate" INTEGER,
    "min_heart_rate" INTEGER,
    "max_heart_rate" INTEGER,
    "stress" INTEGER,
    "wake_battery" INTEGER,
    "synced_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recovery_days_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "training_heart_zones_user_id_key" ON "training_heart_zones"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "recovery_days_user_id_date_key" ON "recovery_days"("user_id", "date");

-- AddForeignKey
ALTER TABLE "training_heart_zones" ADD CONSTRAINT "training_heart_zones_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_days" ADD CONSTRAINT "recovery_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Spec 122: a tela aberta se atualiza quando a sincronização grava.
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "training_heart_zones" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();
CREATE TRIGGER "touch_user_change" AFTER INSERT OR UPDATE OR DELETE ON "recovery_days" FOR EACH ROW EXECUTE FUNCTION "touch_user_change"();

ALTER TABLE "training_activities" ADD CONSTRAINT "training_activities_zones_check" CHECK ("zone1_seconds" >= 0 AND "zone2_seconds" >= 0 AND "zone3_seconds" >= 0 AND "zone4_seconds" >= 0 AND "zone5_seconds" >= 0);
ALTER TABLE "training_heart_zones" ADD CONSTRAINT "training_heart_zones_order_check" CHECK (0 < "zone1_floor" AND "zone1_floor" < "zone2_floor" AND "zone2_floor" < "zone3_floor" AND "zone3_floor" < "zone4_floor" AND "zone4_floor" < "zone5_floor");
ALTER TABLE "recovery_days" ADD CONSTRAINT "recovery_days_values_check" CHECK ("sleep_seconds" >= 0 AND "sleep_score" BETWEEN 0 AND 100 AND "stress" BETWEEN 0 AND 100 AND "wake_battery" BETWEEN 0 AND 100 AND "hrv_ms" >= 0 AND "hrv_low_ms" <= "hrv_high_ms" AND "resting_heart_rate" > 0 AND "min_heart_rate" > 0 AND "max_heart_rate" > 0);
