import { beforeEach, describe, expect, it, vi } from 'vitest'

// The shared Prisma adapter (#229) over a fake client: it registers the model
// it owns, maps rows, and turns Prisma's failures into domain errors. The real
// database is covered by the repository contract in the db-integration job.

const registered = vi.hoisted(() => [] as string[])
vi.mock('../../src/db/index', () => ({
    prisma: {},
    initPrisma: async () => {},
    databaseUnavailableReason: () => null,
    registerPrismaModel: (name: string) => registered.push(name),
}))

import {
    ConflictError,
    NotFoundError,
    UnavailableError,
} from '../../src/domain/errors'
import { createPrismaMovieRepository } from '../../src/kinds/movies/prisma-repository'
import { createPrismaCatalogRepository } from '../../src/kinds/prisma-support'
import { logger } from '../../src/logger'

const row = {
    id: 4,
    title: 'Arrival',
    description: null,
    iasn: null,
    imdbId: 'tt2543164',
    releasedAt: null,
    status: 'COMPLETED',
    rating: 9,
    review: null,
    ratedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
}

let movie: Record<string, ReturnType<typeof vi.fn>>
const client = async () => ({ movie })

beforeEach(() => {
    registered.length = 0
    movie = {
        findMany: vi.fn(async () => [row]),
        findUnique: vi.fn(async () => row),
        create: vi.fn(async () => row),
        update: vi.fn(async () => row),
        delete: vi.fn(async () => row),
    }
})

const prismaError = (code: string) =>
    Object.assign(new Error(`prisma ${code}`), { code })

describe('createPrismaCatalogRepository', () => {
    it('registers its model on first use, not on construction', async () => {
        const repo = createPrismaMovieRepository(client)
        expect(registered).toEqual([])
        await repo.get(4)
        expect(registered).toEqual(['movie'])
    })

    it('lists newest first with a stable tiebreak, and builds the filter', async () => {
        const repo = createPrismaMovieRepository(client)
        await repo.list(
            { status: 'COMPLETED', minRating: 7, search: 'arr' },
            { limit: 10, offset: 20 },
        )
        expect(movie.findMany).toHaveBeenCalledWith({
            where: {
                status: 'COMPLETED',
                rating: { gte: 7 },
                OR: [
                    { title: { contains: 'arr', mode: 'insensitive' } },
                    { description: { contains: 'arr', mode: 'insensitive' } },
                ],
            },
            take: 10,
            skip: 20,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
    })

    it('reads a missing row as NotFoundError', async () => {
        movie.findUnique.mockResolvedValueOnce(null)
        await expect(
            createPrismaMovieRepository(client).get(9),
        ).rejects.toThrow(new NotFoundError('Movie', 9))
    })

    it.each([
        ['P2025', NotFoundError],
        ['P2002', ConflictError],
    ])('translates %s on update', async (code, type) => {
        movie.update.mockRejectedValueOnce(prismaError(code))
        await expect(
            createPrismaMovieRepository(client).update(4, { title: 'x' }),
        ).rejects.toBeInstanceOf(type)
    })

    it('reports a lost connection as unavailable, without the detail', async () => {
        const log = vi.spyOn(logger, 'error').mockImplementation(() => {})
        movie.findMany.mockRejectedValueOnce(prismaError('P1001'))
        const err = await createPrismaMovieRepository(client)
            .list({}, { limit: 1, offset: 0 })
            .catch((e) => e)
        expect(err).toBeInstanceOf(UnavailableError)
        expect(err.message).toBe('Database unavailable: connection failed')
        expect(log).toHaveBeenCalled()
        log.mockRestore()
    })

    it('passes unknown errors through', async () => {
        const boom = new Error('boom')
        movie.delete.mockRejectedValueOnce(boom)
        await expect(
            createPrismaMovieRepository(client).delete(4),
        ).rejects.toBe(boom)
    })

    it('writes drafts and patches as they are', async () => {
        const repo = createPrismaCatalogRepository<any, any, any, any>(
            {
                model: 'movie',
                entity: 'Movie',
                conflict: 'dup',
                toView: (r) => r,
                where: () => ({}),
            },
            client,
        )
        await repo.create({ title: 'a' })
        await repo.update(4, { title: 'b' })
        expect(movie.create).toHaveBeenCalledWith({ data: { title: 'a' } })
        expect(movie.update).toHaveBeenCalledWith({
            where: { id: 4 },
            data: { title: 'b' },
        })
    })
})
