-- AlterTable
ALTER TABLE "backup_import_logs" ADD COLUMN     "groups" TEXT[] DEFAULT ARRAY[]::TEXT[];
