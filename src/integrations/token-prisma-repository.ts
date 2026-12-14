// The `IntegrationTokenRepository` over Postgres (#286): one row per
// provider, the access token encrypted (`token-cipher.ts`).
//
// A row that won't decrypt (TOKEN_ENCRYPTION_KEY changed, or the row was
// edited) reads as no token, with an error logged: the use cases then adopt
// the configured token again instead of failing every read.

import type { StoredToken } from '../domain/integrations/instagram'
import type { IntegrationTokenRepository } from '../domain/integrations/token-repository'
import {
    type PrismaClientSource,
    prismaRunner,
    sharedPrismaClient,
} from '../kinds/prisma-support'
import { logger } from '../logger'
import type { TokenCipher } from './token-cipher'

export function createPrismaTokenRepository(
    cipher: TokenCipher,
    client: PrismaClientSource = sharedPrismaClient,
): IntegrationTokenRepository {
    const run = prismaRunner(client, {
        entity: 'Integration token',
        conflict: 'Integration token already exists',
    })

    const toToken = (row: any, accessToken: string): StoredToken => ({
        provider: row.provider,
        accessToken,
        seedHash: row.seedHash,
        obtainedAt: row.obtainedAt,
        expiresAt: row.expiresAt,
        refreshedAt: row.refreshedAt,
    })

    function decrypted(row: any): StoredToken | null {
        try {
            return toToken(row, cipher.decrypt(row.accessToken))
        } catch (err) {
            logger.error(
                `integration token: the stored ${row.provider} token can't be decrypted (was TOKEN_ENCRYPTION_KEY changed?); the configured token will be adopted again`,
                err instanceof Error ? err : {},
            )
            return null
        }
    }

    return {
        get: (provider) =>
            run(async (db) => {
                const row = await db.integrationToken.findUnique({
                    where: { provider },
                })
                return row ? decrypted(row) : null
            }),

        save: (token) =>
            run(async (db) => {
                const data = {
                    accessToken: cipher.encrypt(token.accessToken),
                    seedHash: token.seedHash,
                    obtainedAt: token.obtainedAt,
                    expiresAt: token.expiresAt,
                    refreshedAt: token.refreshedAt,
                }
                const row = await db.integrationToken.upsert({
                    where: { provider: token.provider },
                    update: data,
                    create: { provider: token.provider, ...data },
                })
                return toToken(row, token.accessToken)
            }),
    }
}
