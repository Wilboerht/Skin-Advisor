-- Cache main-site account profile fields so standalone can render immediately
-- and fall back to known values when the SSO userinfo endpoint is unavailable.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "accountCreatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "birthday" TEXT,
  ADD COLUMN IF NOT EXISTS "hasPassword" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "officialProfileSyncedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastProfileEventAt" TIMESTAMP(3);
