-- Refresh token rotation family: revoke only the compromised rotation chain,
-- not every session belonging to the user.
ALTER TABLE "RefreshToken" ADD COLUMN "familyId" TEXT;

CREATE INDEX "RefreshToken_familyId_revokedAt_idx" ON "RefreshToken"("familyId", "revokedAt");
