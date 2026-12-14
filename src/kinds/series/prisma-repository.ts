// SeriesRepository backed by Prisma (#274). Prisma's types and error codes
// stay in the adapter: callers see domain types and domain errors only.

import type { Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import { shownReview } from '../../domain/review'
import type { ReviewTargets } from '../../reviews/prisma-repository'
import {
    type PrismaClientSource,
    prismaRunner,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
import {
    catalogClient,
    inTransaction,
    LATEST_REVIEW_FIRST,
    WORK_KIND_NAMES,
    type WorkKindValue,
} from '../prisma-works'
import {
    SERIES_TITLE_TAKEN,
    type Series,
    type SeriesDraft,
    type SeriesListFilter,
    type SeriesPatch,
    type SeriesRepository,
} from './domain'

/** The Prisma model this kind owns. */
export const SERIES_MODEL = 'series'

/** A work kind's name → the database enum. */
const KIND_VALUES = Object.fromEntries(
    Object.entries(WORK_KIND_NAMES).map(([value, name]) => [name, value]),
) as Record<string, WorkKindValue>

/**
 * The work kinds a series may be of, by name. Not every work kind: albums
 * group by artist instead (#279). `SeriesKindEnum` in the definition says the
 * same for the published contract.
 */
export const SERIES_KINDS = ['book', 'movie', 'videogame']

const INCLUDE = {
    reviews: {
        orderBy: LATEST_REVIEW_FIRST,
        select: { rating: true, body: true, reviewedAt: true },
    },
} as const

function toSeries(row: any): Series {
    return {
        id: row.id,
        kind: WORK_KIND_NAMES[row.kind as WorkKindValue],
        title: row.title,
        description: row.description ?? null,
        ...shownReview(row.reviews ?? []),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}

const where = (filter: SeriesListFilter) => ({
    ...(filter.kind !== undefined && { kind: KIND_VALUES[filter.kind] }),
    ...searchClause(filter.search),
})

/** Where the review adapter files a series' reviews. */
export function seriesReviewTargets(): ReviewTargets {
    const exists = async (db: any, id: number) =>
        (await db.series.findUnique({
            where: { id },
            select: { id: true },
        })) !== null
    return {
        async resolve(db, id) {
            if (!(await exists(db, id))) throw new NotFoundError('Series', id)
            return { seriesId: id }
        },
        async idOf(_db, target) {
            return target.seriesId ?? null
        },
        async reviewsChanged(tx, target) {
            // The series' resource shows its reviews, so this changes it.
            if (target.seriesId !== undefined) {
                await tx.series.update({
                    where: { id: target.seriesId },
                    data: { updatedAt: new Date() },
                })
            }
        },
    }
}

export function createPrismaSeriesRepository(
    client: PrismaClientSource = sharedPrismaClient,
): SeriesRepository {
    const run = prismaRunner(catalogClient(client, [SERIES_MODEL]), {
        entity: 'Series',
        conflict: SERIES_TITLE_TAKEN,
    })

    async function read(db: any, id: number): Promise<any> {
        const row = await db.series.findUnique({
            where: { id },
            include: INCLUDE,
        })
        if (!row) throw new NotFoundError('Series', id)
        return row
    }

    return {
        list: (filter: SeriesListFilter, page: Page) =>
            run(async (db) => {
                const rows = await db.series.findMany({
                    where: where(filter),
                    take: page.limit,
                    skip: page.offset,
                    include: INCLUDE,
                    // By title. Postgres compares by its collation, so titles
                    // differing only in case or accents may order differently
                    // from the in-memory adapter's.
                    orderBy: [{ title: 'asc' }, { id: 'asc' }],
                })
                return rows.map(toSeries)
            }),

        count: (filter: SeriesListFilter) =>
            run((db) => db.series.count({ where: where(filter) })),

        get: (id: number) =>
            run(async (db) => toSeries(await read(db, id)), id),

        create: (draft: SeriesDraft) =>
            run(async (db) =>
                toSeries(
                    await db.series.create({
                        data: {
                            kind: KIND_VALUES[draft.kind],
                            title: draft.title,
                            description: draft.description,
                        },
                        include: INCLUDE,
                    }),
                ),
            ),

        update: (id: number, patch: SeriesPatch) =>
            run(
                async (db) =>
                    toSeries(
                        await db.series.update({
                            where: { id },
                            data: patch,
                            include: INCLUDE,
                        }),
                    ),
                id,
            ),

        delete: (id: number) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const row = await read(tx, id)
                        // The entries stay in the library, out of the series.
                        // The key refuses a delete that would strand them.
                        await tx.work.updateMany({
                            where: { seriesId: id },
                            data: {
                                seriesId: null,
                                seriesKind: null,
                                seriesPosition: null,
                                updatedAt: new Date(),
                            },
                        })
                        // Its reviews go with it (they cascade).
                        await tx.series.delete({ where: { id } })
                        return toSeries(row)
                    }),
                id,
            ),
    }
}
