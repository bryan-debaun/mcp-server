import { beforeEach, describe, expect, it } from 'vitest'
import type { StoredToken } from '../../src/domain/integrations/instagram'
import type { IntegrationTokenRepository } from '../../src/domain/integrations/token-repository'

/**
 * What every `IntegrationTokenRepository` must do (#286). The unit suite runs
 * it against the in-memory adapter; the db-integration job against Postgres.
 */
export interface TokenContractFixture {
    repo: IntegrationTokenRepository
    /** A provider name no other test uses. */
    provider: string
}

const token = (
    provider: string,
    over: Partial<StoredToken> = {},
): StoredToken => ({
    provider,
    accessToken: 'IGAA-first',
    seedHash: 'a'.repeat(64),
    obtainedAt: new Date('2026-12-01T00:00:00.000Z'),
    expiresAt: new Date('2027-01-30T00:00:00.000Z'),
    refreshedAt: null,
    ...over,
})

export function tokenRepositoryContract(
    name: string,
    setUp: () => Promise<TokenContractFixture>,
): void {
    describe(`${name}: IntegrationTokenRepository contract`, () => {
        let f: TokenContractFixture

        beforeEach(async () => {
            f = await setUp()
        })

        it('has nothing for a provider never stored', async () => {
            expect(await f.repo.get(f.provider)).toBeNull()
        })

        it('stores a token and reads it back whole', async () => {
            const saved = await f.repo.save(token(f.provider))
            expect(saved).toEqual(token(f.provider))
            expect(await f.repo.get(f.provider)).toEqual(token(f.provider))
        })

        it('replaces the provider’s token on the next save', async () => {
            await f.repo.save(token(f.provider))
            const refreshed = token(f.provider, {
                accessToken: 'IGAA-second',
                obtainedAt: new Date('2026-12-08T00:00:00.000Z'),
                expiresAt: new Date('2027-02-06T00:00:00.000Z'),
                refreshedAt: new Date('2026-12-08T00:00:00.000Z'),
            })
            await f.repo.save(refreshed)
            expect(await f.repo.get(f.provider)).toEqual(refreshed)
        })
    })
}
