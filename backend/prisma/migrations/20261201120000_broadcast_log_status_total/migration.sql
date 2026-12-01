-- F7/F16 backfill — databases baselined from the original `prisma db push`
-- schema never received these columns, so add them idempotently.
ALTER TABLE "broadcast_logs" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'DONE';
ALTER TABLE "broadcast_logs" ADD COLUMN IF NOT EXISTS "total" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "broadcast_logs_status_idx" ON "broadcast_logs"("status");
