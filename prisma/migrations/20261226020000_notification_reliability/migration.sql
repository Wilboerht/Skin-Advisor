ALTER TABLE "NotificationTask" ADD COLUMN "providerMessageId" TEXT;
CREATE INDEX "NotificationTask_status_updatedAt_idx" ON "NotificationTask"("status", "updatedAt");
CREATE INDEX "NotificationTask_sentAt_idx" ON "NotificationTask"("sentAt");

CREATE TABLE "NotificationPreference" (
  "userId" TEXT NOT NULL,
  "topic" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId", "topic"),
  CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "NotificationDailyQuota" (
  "userId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "topic" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationDailyQuota_pkey" PRIMARY KEY ("userId", "date", "topic"),
  CONSTRAINT "NotificationDailyQuota_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "NotificationDailyQuota_date_idx" ON "NotificationDailyQuota"("date");
