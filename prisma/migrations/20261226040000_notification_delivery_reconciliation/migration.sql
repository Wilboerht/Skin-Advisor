ALTER TABLE "NotificationTask" ADD COLUMN "upstreamTaskIds" JSONB;
ALTER TABLE "NotificationTask" ADD COLUMN "acceptedAt" TIMESTAMP(3);
ALTER TABLE "NotificationTask" ADD COLUMN "deliveredAt" TIMESTAMP(3);
CREATE INDEX "NotificationTask_status_acceptedAt_idx" ON "NotificationTask"("status", "acceptedAt");
