-- 用户禁用来源拆分 + 管理端删除墓碑
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "localDisabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "mainStatusDisabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "UserDeletionTombstone" (
  "userId" TEXT NOT NULL,
  "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedBy" TEXT,
  CONSTRAINT "UserDeletionTombstone_pkey" PRIMARY KEY ("userId")
);

CREATE INDEX IF NOT EXISTS "UserDeletionTombstone_deletedAt_idx"
  ON "UserDeletionTombstone"("deletedAt");
