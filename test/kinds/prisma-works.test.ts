import { beforeEach, describe, expect, it, vi } from 'vitest'

// The work kinds' shared Prisma logic (#232) over fakes: how the new shape
// reads back as the API's fields, and how a rating or review change lands on
// the latest review. The real database is covered by the repository
// contracts in the db-integration job.

const registered = vi.hoisted(() => [] as string[])
vi.mock('../../src/db/index', () => ({
    prisma: {},
    initPrisma: async () => {},
    databaseUnavailableReason: () => null,
    registerPrismaModel: (name: string) => registered.push(name),
}))

import { NotFoundError } from '../../src/domain/errors'
import type { Rating } from '../../src/domain/rating'
import { createPrismaMovieRepository } from '../../src/kinds/movies/prisma-repository'
import {
    CATALOG_MODELS,
    updateWork,
    workChange,
    workFields,
    workWhere,
} from '../../src/kinds/prisma-works'

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const work = (over: object = {}) => ({
    id: 10,
    title: 'Arrival',
    description: null,
    releasedOn: at('2016-11-11'),
    createdAt: at('2026-01-01'),
    updatedAt: at('2026-01-02'),
    libraryEntry: { status: 'COMPLETED' },
    reviews: [],
    ...over,
})

describe('workFields', () => {
    it('shows the latest review as the rating, review and ratedAt', () => {
        const fields = workFields(
            work({
                reviews: [
                    {
                        rating: 9,
                        body: 'Heptapods',
                        reviewedAt: at('2026-03-01'),
                    },
                ],
            }),
        )
        expect(fields).toMatchObject({
            title: 'Arrival',
            released: at('2016-11-11'),
            status: 'COMPLETED',
            rating: 9,
            review: 'Heptapods',
            ratedAt: at('2026-03-01'),
        })
    })

    it('keeps showing the last rating when a newer review has only text (#238)', () => {
        const fields = workFields(
            work({
                reviews: [
                    {
                        rating: null,
                        body: 'Halfway again',
                        reviewedAt: at('2026-05-01'),
                    },
                    { rating: 8, body: null, reviewedAt: at('2026-03-01') },
                    {
                        rating: 5,
                        body: 'Slow start',
                        reviewedAt: at('2020-01-01'),
                    },
                ],
            }),
        )
        expect(fields).toMatchObject({
            rating: 8,
            ratedAt: at('2026-03-01'),
            review: 'Halfway again',
        })
    })

    it('has no ratedAt for a review without a rating, as before', () => {
        const fields = workFields(
            work({
                reviews: [
                    {
                        rating: null,
                        body: 'Halfway',
                        reviewedAt: at('2026-03-01'),
                    },
                ],
            }),
        )
        expect(fields).toMatchObject({
            rating: null,
            review: 'Halfway',
            ratedAt: null,
        })
    })

    it('reads a work with no review and no entry as unrated and not started', () => {
        expect(
            workFields(work({ reviews: [], libraryEntry: null })),
        ).toMatchObject({
            status: 'NOT_STARTED',
            rating: null,
            review: null,
            ratedAt: null,
        })
    })
})

describe('workWhere', () => {
    it('filters on the library entry and the work, leaving minRating to list', () => {
        expect(
            workWhere({ status: 'IN_PROGRESS', minRating: 7, search: 'arr' }),
        ).toEqual({
            libraryEntry: { status: 'IN_PROGRESS' },
            OR: [
                { title: { contains: 'arr', mode: 'insensitive' } },
                { description: { contains: 'arr', mode: 'insensitive' } },
            ],
        })
    })

    it('adds nothing for an empty filter', () => {
        expect(workWhere({})).toEqual({})
    })
})

describe('workChange', () => {
    it('picks the shared fields and renames the release date', () => {
        expect(
            workChange(
                {
                    title: 'x',
                    imdbId: 'tt1',
                    releasedAt: null,
                    rating: undefined,
                },
                'releasedAt',
            ),
        ).toEqual({ title: 'x', released: null })
    })
})

describe('updateWork', () => {
    let tx: any
    const latest = {
        id: 5,
        rating: 7,
        body: 'Fine',
        reviewedAt: at('2026-01-01'),
    }

    beforeEach(() => {
        tx = {
            work: { update: vi.fn(async () => ({})) },
            libraryEntry: { upsert: vi.fn(async () => ({})) },
            review: {
                findMany: vi.fn(async () => [latest]),
                create: vi.fn(async () => ({})),
                update: vi.fn(async () => ({})),
                delete: vi.fn(async () => ({})),
            },
        }
    })

    it('edits the latest review, keeping what the change leaves out', async () => {
        await updateWork(tx, 10, {
            rating: 9 as Rating,
            ratedAt: at('2026-02-01'),
        })
        expect(tx.review.update).toHaveBeenCalledWith({
            where: { id: 5 },
            data: { rating: 9, body: 'Fine', reviewedAt: at('2026-02-01') },
        })
    })

    it('keeps the review date when only the text changes', async () => {
        await updateWork(tx, 10, { review: 'Better on rewatch' })
        expect(tx.review.update).toHaveBeenCalledWith({
            where: { id: 5 },
            data: { rating: 7, body: 'Better on rewatch' },
        })
    })

    it('deletes the latest review when it would be left empty', async () => {
        await updateWork(tx, 10, { rating: null, ratedAt: null, review: null })
        expect(tx.review.delete).toHaveBeenCalledWith({ where: { id: 5 } })
        expect(tx.review.update).not.toHaveBeenCalled()
    })

    it('clears a rating on the review it is shown from, and puts a new one on the newest (#238)', async () => {
        const note = {
            id: 6,
            rating: null,
            body: 'Halfway',
            reviewedAt: at('2026-03-01'),
        }
        tx.review.findMany.mockResolvedValueOnce([note, latest])
        await updateWork(tx, 10, { rating: null, ratedAt: null })
        // The newest is a note: the rating shown is review 5's.
        expect(tx.review.update).toHaveBeenCalledWith({
            where: { id: 5 },
            data: { rating: null, body: 'Fine' },
        })

        tx.review.update.mockClear()
        tx.review.findMany.mockResolvedValueOnce([note, latest])
        await updateWork(tx, 10, {
            rating: 9 as Rating,
            ratedAt: at('2026-04-01'),
        })
        expect(tx.review.update).toHaveBeenCalledTimes(1)
        expect(tx.review.update).toHaveBeenCalledWith({
            where: { id: 6 },
            data: { rating: 9, body: 'Halfway', reviewedAt: at('2026-04-01') },
        })
    })

    it('creates a review when there is none', async () => {
        tx.review.findMany.mockResolvedValueOnce([])
        await updateWork(tx, 10, {
            rating: 8 as Rating,
            ratedAt: at('2026-02-01'),
        })
        expect(tx.review.create).toHaveBeenCalledWith({
            data: {
                workId: 10,
                rating: 8,
                body: null,
                reviewedAt: at('2026-02-01'),
            },
        })
    })

    it('leaves reviews and the entry alone when the change has neither', async () => {
        await updateWork(tx, 10, { title: 'Renamed' })
        expect(tx.work.update).toHaveBeenCalledWith({
            where: { id: 10 },
            data: { title: 'Renamed', updatedAt: expect.any(Date) },
        })
        expect(tx.review.findMany).not.toHaveBeenCalled()
        expect(tx.libraryEntry.upsert).not.toHaveBeenCalled()
    })

    it('sets the status on the library entry, creating one if missing', async () => {
        await updateWork(tx, 10, { status: 'IN_PROGRESS' })
        expect(tx.libraryEntry.upsert).toHaveBeenCalledWith({
            where: { workId: 10 },
            create: { workId: 10, status: 'IN_PROGRESS' },
            update: { status: 'IN_PROGRESS' },
        })
    })
})

describe('createPrismaWorkRepository', () => {
    const row = {
        id: 4,
        workId: 10,
        iasn: null,
        imdbId: 'tt2543164',
        work: work(),
    }
    let movie: any
    let queryRaw: any
    const client = async () => ({ movie, $queryRaw: queryRaw })

    beforeEach(() => {
        registered.length = 0
        queryRaw = vi.fn(async () => [])
        movie = {
            findMany: vi.fn(async () => [row]),
            findUnique: vi.fn(async () => row),
        }
    })

    it('registers its own and the catalog models on first use', async () => {
        const repo = createPrismaMovieRepository(client)
        expect(registered).toEqual([])
        await repo.get(4)
        expect(registered).toEqual([...CATALOG_MODELS, 'movie'])
    })

    it('lists newest work first, the detail id breaking ties', async () => {
        await createPrismaMovieRepository(client).list(
            { search: 'arr' },
            { limit: 10, offset: 20 },
        )
        expect(movie.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    work: expect.objectContaining({ OR: expect.any(Array) }),
                },
                take: 10,
                skip: 20,
                orderBy: [{ work: { createdAt: 'desc' } }, { id: 'desc' }],
            }),
        )
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it("compares minRating with each work's latest review only (#238)", async () => {
        queryRaw.mockResolvedValueOnce([{ workId: 10 }, { workId: 12 }])
        await createPrismaMovieRepository(client).list(
            { minRating: 7 },
            { limit: 10, offset: 0 },
        )
        // The latest review per work, via DISTINCT ON, compared with the bound.
        const [sql, min] = queryRaw.mock.calls[0]
        expect(sql.join('?')).toMatch(/DISTINCT ON \("workId"\)/)
        expect(sql.join('?')).toMatch(/"reviewedAt" DESC, id DESC/)
        expect(min).toBe(7)
        expect(movie.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { AND: [{ work: {} }, { workId: { in: [10, 12] } }] },
            }),
        )
    })

    it('reads the detail row with its work as the view', async () => {
        expect(await createPrismaMovieRepository(client).get(4)).toMatchObject({
            id: 4,
            title: 'Arrival',
            imdbId: 'tt2543164',
            releasedAt: at('2016-11-11'),
            status: 'COMPLETED',
        })
    })

    it('reads a missing row as NotFoundError', async () => {
        movie.findUnique.mockResolvedValueOnce(null)
        await expect(
            createPrismaMovieRepository(client).get(9),
        ).rejects.toThrow(new NotFoundError('Movie', 9))
    })
})
