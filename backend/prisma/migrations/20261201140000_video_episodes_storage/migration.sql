-- CreateTable: video_episodes
CREATE TABLE IF NOT EXISTS "video_episodes" (
    "id" SERIAL NOT NULL,
    "video_id" INTEGER NOT NULL,
    "episode_number" INTEGER NOT NULL,
    "title" TEXT,
    "storage_channel_id" TEXT NOT NULL,
    "storage_message_id" INTEGER NOT NULL,
    "telegram_file_id" TEXT,
    "posted_comments" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_episodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable: storage_media
CREATE TABLE IF NOT EXISTS "storage_media" (
    "id" SERIAL NOT NULL,
    "channel_id" TEXT NOT NULL,
    "message_id" INTEGER NOT NULL,
    "file_id" TEXT,
    "file_unique_id" TEXT,
    "media_type" TEXT NOT NULL DEFAULT 'VIDEO',
    "file_name" TEXT,
    "caption" TEXT,
    "duration" INTEGER,
    "is_assigned" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storage_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "video_episodes_video_id_episode_number_key" ON "video_episodes"("video_id", "episode_number");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "video_episodes_video_id_idx" ON "video_episodes"("video_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "storage_media_channel_id_message_id_key" ON "storage_media"("channel_id", "message_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "storage_media_is_assigned_created_at_idx" ON "storage_media"("is_assigned", "created_at");

-- AddForeignKey
ALTER TABLE "video_episodes" ADD CONSTRAINT "video_episodes_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "video_thumbnail"("id") ON DELETE CASCADE ON UPDATE CASCADE;
