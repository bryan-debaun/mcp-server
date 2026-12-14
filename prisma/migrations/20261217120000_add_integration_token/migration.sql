-- Credentials for outside accounts the server reads (#286): Instagram's
-- long-lived token, which expires after 60 days unless refreshed, so it
-- can't live in an environment variable alone. One row per provider.
--
-- "accessToken" holds AES-256-GCM ciphertext, never the token itself: the
-- standard read policy below is open to every role (docs/rls.md).
CREATE TABLE "IntegrationToken" (
    "provider" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "seedHash" TEXT NOT NULL,
    "obtainedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "refreshedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationToken_pkey" PRIMARY KEY ("provider")
);

SELECT apply_standard_rls('"IntegrationToken"');
