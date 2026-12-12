import { beforeEach, describe, expect, it } from 'vitest'
import type {
    VideoGameDraft,
    VideoGameRepository,
} from '../../../src/kinds/videogames/domain'
import {
    type CatalogContractFixture,
    catalogRepositoryContract,
} from '../catalog-repository-contract'

/**
 * What every VideoGameRepository must do (#230): the catalog contract, plus
 * the platform filter. Run against the in-memory adapter in the unit suite
 * and against Postgres in the db-integration job.
 */
export type VideoGameContractFixture =
    CatalogContractFixture<VideoGameDraft> & {
        repo: VideoGameRepository
    }

const blank = (tag: string): VideoGameDraft => ({
    title: `${tag} Outer Wilds`,
    description: null,
    platform: 'PC',
    igdbId: null,
    releasedAt: null,
    status: 'NOT_STARTED',
    rating: null,
    ratedAt: null,
    review: null,
})

export function videoGameRepositoryContract(
    adapter: string,
    setup: () => Promise<VideoGameContractFixture>,
): void {
    catalogRepositoryContract(
        {
            name: 'VideoGame',
            blank,
            unique: [{ field: 'igdbId', value: (tag) => `${tag}igdb` }],
        },
        adapter,
        setup,
    )

    describe(`VideoGameRepository platform filter: ${adapter}`, () => {
        let f: VideoGameContractFixture
        beforeEach(async () => {
            f = await setup()
        })

        it('filters by platform, and stores each platform', async () => {
            const onXbox = await f.repo.create({
                ...blank(f.tag),
                platform: 'Xbox',
            })
            await f.repo.create({ ...blank(f.tag), platform: 'PlayStation' })
            const found = await f.repo.list(
                { search: f.tag, platform: 'Xbox' },
                { limit: 50, offset: 0 },
            )
            expect(found).toEqual([
                expect.objectContaining({ id: onXbox.id, platform: 'Xbox' }),
            ])
        })
    })
}
