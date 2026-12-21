-- CreateEnum
CREATE TYPE "UsdValueSource" AS ENUM ('INFORMED', 'ESTIMATED');

-- AlterTable
ALTER TABLE "position_transactions" ADD COLUMN     "amount_usd" DECIMAL(24,2),
ADD COLUMN     "amount_usd_source" "UsdValueSource",
ADD COLUMN     "exchange_rate_brl" DECIMAL(20,8),
ADD COLUMN     "exchange_rate_source" "UsdValueSource";
