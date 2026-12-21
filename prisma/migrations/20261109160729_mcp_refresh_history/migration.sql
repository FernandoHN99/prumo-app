/*
  Warnings:

  - You are about to drop the column `previous_refresh_token_hash` on the `mcp_connections` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "mcp_connections_previous_refresh_token_hash_key";

-- AlterTable
ALTER TABLE "mcp_connections" DROP COLUMN "previous_refresh_token_hash",
ADD COLUMN     "used_refresh_token_hashes" TEXT[] DEFAULT ARRAY[]::TEXT[];
