-- AlterTable
ALTER TABLE "video_episodes" ADD COLUMN IF NOT EXISTS "backup_channel_id" TEXT;
ALTER TABLE "video_episodes" ADD COLUMN IF NOT EXISTS "backup_message_id" INTEGER;
