ALTER TABLE "RefreshToken" ADD COLUMN "oauthSessionId" TEXT;
CREATE INDEX "RefreshToken_userId_oauthSessionId_revokedAt_idx"
  ON "RefreshToken"("userId", "oauthSessionId", "revokedAt");

CREATE TABLE "SsoRevocationTask" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "tokenCiphertext" TEXT NOT NULL,
  "tokenType" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextRetryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SsoRevocationTask_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SsoRevocationTask_tokenHash_key" ON "SsoRevocationTask"("tokenHash");
CREATE INDEX "SsoRevocationTask_nextRetryAt_expiresAt_idx"
  ON "SsoRevocationTask"("nextRetryAt", "expiresAt");
