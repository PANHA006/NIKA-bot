-- CreateTable
CREATE TABLE "vip_invite_links" (
    "id" SERIAL NOT NULL,
    "invite_link" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "telegram_id" TEXT NOT NULL,
    "used" BOOLEAN NOT NULL DEFAULT false,
    "used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vip_invite_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vip_invite_links_invite_link_key" ON "vip_invite_links"("invite_link");

-- CreateIndex
CREATE INDEX "vip_invite_links_telegram_id_channel_id_used_expires_at_idx" ON "vip_invite_links"("telegram_id", "channel_id", "used", "expires_at");

-- CreateIndex
CREATE INDEX "vip_invite_links_expires_at_idx" ON "vip_invite_links"("expires_at");
