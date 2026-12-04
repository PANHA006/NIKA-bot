-- Drop old single-column index replaced by composite (status, create_at)
DROP INDEX IF EXISTS "video_thumbnail_status_idx";

-- CreateIndex: Users (filter=BANNED + pagination sort)
CREATE INDEX IF NOT EXISTS "users_is_banned_idx" ON "users"("is_banned");
CREATE INDEX IF NOT EXISTS "users_created_at_idx" ON "users"("created_at");

-- CreateIndex: Payments (status filter + pagination sort + cleanup)
CREATE INDEX IF NOT EXISTS "payments_status_created_at_idx" ON "payments"("status", "created_at");
CREATE INDEX IF NOT EXISTS "payments_created_at_idx" ON "payments"("created_at");

-- CreateIndex: VideoThumbnail (status filter + pagination sort)
CREATE INDEX IF NOT EXISTS "video_thumbnail_status_create_at_idx" ON "video_thumbnail"("status", "create_at");
CREATE INDEX IF NOT EXISTS "video_thumbnail_create_at_idx" ON "video_thumbnail"("create_at");

-- CreateIndex: StorageMedia (recent media sort)
CREATE INDEX IF NOT EXISTS "storage_media_created_at_idx" ON "storage_media"("created_at");

-- Optional GIN trigram indexes for fast ILIKE '%...%' search
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "video_thumbnail_title_trgm_idx" ON "video_thumbnail" USING gin ("video_title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "users_name_trgm_idx" ON "users" USING gin ("name" gin_trgm_ops);
