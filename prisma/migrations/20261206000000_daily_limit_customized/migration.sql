-- Distinguish "system default 10" from "admin explicitly set 10".
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "dailyTestLimitCustomized" BOOLEAN NOT NULL DEFAULT false;

-- Existing non-default values were necessarily admin overrides; mark them so
-- quota logic keeps honoring them after the new flag is introduced.
UPDATE "User"
SET "dailyTestLimitCustomized" = true
WHERE "dailyTestLimit" <> 10;
