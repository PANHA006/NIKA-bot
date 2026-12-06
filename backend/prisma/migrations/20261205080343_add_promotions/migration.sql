-- CreateEnum
CREATE TYPE "PromotionAudience" AS ENUM ('ALL_USERS', 'FIRST_TIME_ONLY');

-- DropIndex
DROP INDEX "users_name_trgm_idx";

-- DropIndex
DROP INDEX "video_thumbnail_title_trgm_idx";

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "promotion_id" INTEGER;

-- CreateTable
CREATE TABLE "promotions" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "audience" "PromotionAudience" NOT NULL DEFAULT 'ALL_USERS',
    "monthly_price" DECIMAL(10,2),
    "lifetime_price" DECIMAL(10,2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "start_at" TIMESTAMP(3),
    "end_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promotions_is_active_start_at_end_at_idx" ON "promotions"("is_active", "start_at", "end_at");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "promotions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
