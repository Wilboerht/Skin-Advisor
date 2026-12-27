CREATE TABLE "NotificationTask" (
  "id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'wechat',
  "dedupeKey" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sessionId" TEXT,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "lastAttemptAt" TIMESTAMP(3),
  "lastHttpStatus" INTEGER,
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationTask_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationTask_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "NotificationTask_dedupeKey_key" ON "NotificationTask"("dedupeKey");
CREATE INDEX "NotificationTask_status_nextAttemptAt_idx" ON "NotificationTask"("status", "nextAttemptAt");
CREATE INDEX "NotificationTask_status_leaseExpiresAt_idx" ON "NotificationTask"("status", "leaseExpiresAt");
CREATE INDEX "NotificationTask_userId_createdAt_idx" ON "NotificationTask"("userId", "createdAt");
CREATE INDEX "NotificationTask_sessionId_idx" ON "NotificationTask"("sessionId");
