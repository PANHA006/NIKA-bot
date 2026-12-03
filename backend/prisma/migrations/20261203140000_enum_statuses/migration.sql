-- បម្លែងវាលសំខាន់ (លុយ និងការចូលដំណើរការ) ពី String ទៅ Enum
-- ត្រូវរត់លើ DB ដែលតម្លៃទាំងអស់ស្ថិតក្នុងសំណុំខាងក្រោម (បានផ្ទៀងផ្ទាត់ ៣ ធ្នូ ២០២៦)
-- ចំណាំ៖ DEFAULT ត្រូវ DROP មុនប្តូរ type រួច SET ឡើងវិញ (បើមិនដូច្នេះ Postgres មិន cast ស្វ័យប្រវត្តិ)

CREATE TYPE "PlanType" AS ENUM ('MONTHLY', 'LIFETIME', 'TRIAL');
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CANCELLED');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');
CREATE TYPE "ChannelRole" AS ENUM ('VIP', 'SERVICE', 'FREE', 'BACKUP', 'STORAGE');
CREATE TYPE "ChannelStatus" AS ENUM ('LIVE', 'BANNED');

ALTER TABLE "subscriptions" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "payments" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "channels" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "channels" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "subscriptions"
  ALTER COLUMN "plan_type" TYPE "PlanType" USING "plan_type"::"PlanType",
  ALTER COLUMN "status" TYPE "SubscriptionStatus" USING "status"::"SubscriptionStatus";

ALTER TABLE "payments"
  ALTER COLUMN "plan_type" TYPE "PlanType" USING "plan_type"::"PlanType",
  ALTER COLUMN "status" TYPE "PaymentStatus" USING "status"::"PaymentStatus";

ALTER TABLE "channels"
  ALTER COLUMN "role" TYPE "ChannelRole" USING "role"::"ChannelRole",
  ALTER COLUMN "status" TYPE "ChannelStatus" USING "status"::"ChannelStatus";

ALTER TABLE "subscriptions" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
ALTER TABLE "payments" ALTER COLUMN "status" SET DEFAULT 'PENDING';
ALTER TABLE "channels" ALTER COLUMN "role" SET DEFAULT 'BACKUP';
ALTER TABLE "channels" ALTER COLUMN "status" SET DEFAULT 'LIVE';
