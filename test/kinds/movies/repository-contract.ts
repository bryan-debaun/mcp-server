import { beforeEach, describe, expect, it } from 'vitest'
import type { Rating } from '../../../src/domain/rating'
import type {
    MovieDraft,
    MovieRepository,
} from '../../../src/kinds/movies/domain'
import {
    type CatalogContractFixture,
    catalogRepositoryContract,
} from '../catalog-repository-contract'
import {
    memorySeriesSource,
    type SeriesSource,
    seriesPlacementContract,
} from '../series-placement-contract'

/**
 * What every MovieRepository must do (#229): the catalog contract, plus the
 * status filter. Run against the in-memory adapter in the unit suite and
 * against Postgres in the db-integration job.
 */
export type MovieContractFixture = CatalogContractFixture<MovieDraft> & {
    repo: MovieRepository
    /** Series to place entries in (#274). Defaults to the in-memory source. */
    series?: SeriesSource
}

const blank = (tag: string): MovieDraft => ({
    title: `${tag} Arrival`,
    description: null,
    iasn: null,
    imdbId: null,
    tmdbId: null,
    releasedAt: null,
    status: 'NOT_STARTED',
    rating: null,
    ratedAt: null,
    review: null,
    seriesId: null,
    seriesPosition: null,
})

export function movieRepositoryContract(
    adapter: string,
    setup: () => Promise<MovieContractFixture>,
): void {
    catalogRepositoryContract(
        {
            name: 'Movie',
            blank,
            unique: [
                { field: 'imdbId', value: (tag) => `${tag}tt2543164` },
                { field: 'iasn', value: (tag) => `${tag}iasn` },
                { field: 'tmdbId', value: (tag) => `${tag}329865` },
            ],
        },
        adapter,
        setup,
    )

    seriesPlacementContract('Movie', adapter, blank, async () => {
        const f = await setup()
        return { ...f, series: f.series ?? memorySeriesSource() }
    })

    describe(`MovieRepository status filter: ${adapter}`, () => {
        let f: MovieContractFixture
        beforeEach(async () => {
            f = await setup()
        })

        it('filters by status, with the other filters', async () => {
            const watched = await f.repo.create({
                ...blank(f.tag),
                status: 'COMPLETED',
                rating: 8 as Rating,
                releasedAt: new Date('2016-11-11T00:00:00.000Z'),
            })
            await f.repo.create({ ...blank(f.tag), rating: 9 as Rating })
            const found = await f.repo.list(
                { search: f.tag, status: 'COMPLETED', minRating: 7 },
                { limit: 50, offset: 0 },
            )
            expect(found).toEqual([
                expect.objectContaining({
                    id: watched.id,
                    releasedAt: new Date('2016-11-11T00:00:00.000Z'),
                }),
            ])
        })
    })
}
