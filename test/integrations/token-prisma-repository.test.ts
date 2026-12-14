import { randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/logger', () => ({
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import { createTokenCipher } from '../../src/integrations/token-cipher'
import { createPrismaTokenRepository } from '../../src/integrations/token-prisma-repository'
import { logger } from '../../src/logger'

// The Prisma adapter's handling of what it stores (#286), over a stand-in
// client; the contract itself runs against Postgres in the db-integration job.

const key = () => randomBytes(32).toString('base64')

function fakeDb() {
    const rows = new Map<string, any>()
    return {
        rows,
        client: async () => ({
            integrationToken: {
                findUnique: async ({ where }: any) =>
                    rows.get(where.provider) ?? null,
                upsert: async ({ where, create, update }: any) => {
                    const row = rows.has(where.provider)
                        ? { ...rows.get(where.provider), ...update }
                        : { ...create }
                    rows.set(where.provider, row)
                    return row
                },
            },
        }),
    }
}

const token = {
    provider: 'instagram',
    accessToken: 'IGAA-secret',
    seedHash: 'c'.repeat(64),
    obtainedAt: new Date('2026-12-14T00:00:00.000Z'),
    expiresAt: new Date('2027-02-12T00:00:00.000Z'),
    refreshedAt: null,
}

describe('the Prisma token store (#286)', () => {
    it('writes ciphertext and reads the token back', async () => {
        const db = fakeDb()
        const repo = createPrismaTokenRepository(
            createTokenCipher(key()),
            db.client,
        )
        expect(await repo.save(token)).toEqual(token)
        expect(db.rows.get('instagram').accessToken).not.toContain(
            'IGAA-secret',
        )
        expect(await repo.get('instagram')).toEqual(token)
    })

    it('reads a row it can no longer decrypt as no token, and says why', async () => {
        const db = fakeDb()
        await createPrismaTokenRepository(
            createTokenCipher(key()),
            db.client,
        ).save(token)
        const rekeyed = createPrismaTokenRepository(
            createTokenCipher(key()),
            db.client,
        )
        expect(await rekeyed.get('instagram')).toBeNull()
        expect(logger.error).toHaveBeenCalledWith(
            expect.stringContaining('TOKEN_ENCRYPTION_KEY'),
            expect.any(Error),
        )
    })
})
