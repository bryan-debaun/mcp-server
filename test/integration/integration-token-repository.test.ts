import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import { createTokenCipher } from '../../src/integrations/token-cipher'
import { createPrismaTokenRepository } from '../../src/integrations/token-prisma-repository'
import { tokenRepositoryContract } from '../integrations/token-repository-contract'

// Outside-account tokens against real Postgres (#286), in the db-integration
// job. Each test uses a provider of its own, so a real `instagram` row is
// never touched; they are removed after.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('IntegrationTokenRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const PREFIX = 'contract-test-'
    const cipher = createTokenCipher(randomBytes(32).toString('base64'))
    let n = 0

    beforeAll(async () => {
        await initPrisma()
    })
    afterAll(async () => {
        await prisma.integrationToken.deleteMany({
            where: { provider: { startsWith: PREFIX } },
        })
    })

    tokenRepositoryContract('Prisma', async () => ({
        repo: createPrismaTokenRepository(cipher),
        provider: `${PREFIX}${++n}`,
    }))

    describe('IntegrationTokenRepository: Prisma, at rest', () => {
        it('stores the token encrypted, never in the clear', async () => {
            const provider = `${PREFIX}at-rest`
            await createPrismaTokenRepository(cipher).save({
                provider,
                accessToken: 'IGAA-visible-if-broken',
                seedHash: 'b'.repeat(64),
                obtainedAt: new Date(),
                expiresAt: new Date(Date.now() + 1000),
                refreshedAt: null,
            })
            const row = await prisma.integrationToken.findUnique({
                where: { provider },
            })
            expect(row?.accessToken).toMatch(/^v1:/)
            expect(row?.accessToken).not.toContain('IGAA-visible-if-broken')
        })
    })
}
