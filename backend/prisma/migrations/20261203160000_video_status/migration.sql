-- CreateEnum
CREATE TYPE "VideoStatus" AS ENUM ('ONGOING', 'COMPLETE');

-- AlterTable
ALTER TABLE "video_thumbnail" ADD COLUMN "status" "VideoStatus" NOT NULL DEFAULT 'ONGOING';

-- CreateIndex
CREATE INDEX "video_thumbnail_status_idx" ON "video_thumbnail"("status");
