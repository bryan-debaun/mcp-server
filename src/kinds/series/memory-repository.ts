// In-memory SeriesRepository, for tests. Held to the same contract as the
// Prisma adapter by `test/kinds/series/repository-contract.ts`.
//
// Like the other kinds' in-memory adapters it keeps no reviews (a series
// reads as unrated here) and can't see the entries, which name their series
// from the kinds' own stores: deleting a series unlinks its entries in
// Postgres only.

import type { Clock } from '../../domain/catalog-repository'
import { createMemoryCatalogRepository, matchesSearch } from '../memory-support'
import {
    SERIES_TITLE_TAKEN,
    type Series,
    type SeriesDraft,
    type SeriesListFilter,
    type SeriesPatch,
    type SeriesRepository,
} from './domain'

type StoredSeries = Omit<Series, 'rating' | 'review' | 'ratedAt'>

const unrated = (row: StoredSeries): Series => ({
    ...row,
    rating: null,
    review: null,
    ratedAt: null,
})

/** By title, then id: the Prisma adapter's order. */
function byTitle(a: StoredSeries, b: StoredSeries): number {
    return a.title.localeCompare(b.title) || a.id - b.id
}

export function createMemorySeriesRepository(
    clock: Clock = () => new Date(),
): SeriesRepository {
    const rows = createMemoryCatalogRepository<
        StoredSeries,
        SeriesDraft,
        SeriesPatch,
        SeriesListFilter
    >(
        {
            entity: 'Series',
            unique: [],
            conflict: '',
            uniqueTogether: [
                { fields: ['kind', 'title'], conflict: SERIES_TITLE_TAKEN },
            ],
            matches: (series, filter) =>
                (filter.kind === undefined || series.kind === filter.kind) &&
                matchesSearch(filter.search, series.title, series.description),
            compare: byTitle,
        },
        clock,
    )
    return {
        list: async (filter, page) =>
            (await rows.list(filter, page)).map(unrated),
        count: (filter) => rows.count(filter),
        get: async (id) => unrated(await rows.get(id)),
        create: async (draft) => unrated(await rows.create(draft)),
        update: async (id, patch) => unrated(await rows.update(id, patch)),
        delete: async (id) => unrated(await rows.delete(id)),
    }
}
