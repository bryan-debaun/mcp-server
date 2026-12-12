import { beforeEach, describe, expect, it, vi } from 'vitest'

// Every catalog kind that carries a rating must accept, bound and clear it the
// same way (#227: movies and video games couldn't set one at all).

vi.mock('../../../src/db/index', () => {
    const echo = async (args: any) => ({
        id: 1,
        status: 'NOT_STARTED',
        ...args.data,
        authors: [],
    })
    return {
        prisma: {
            book: { create: vi.fn(echo), update: vi.fn(echo) },
            bookAuthor: { deleteMany: vi.fn(async () => ({ count: 0 })) },
            movie: { create: vi.fn(echo), update: vi.fn(echo) },
            videoGame: {
                create: vi.fn(echo),
                update: vi.fn(echo),
                findMany: vi.fn(async () => []),
            },
        },
    }
})

import { prisma } from '../../../src/db/index'
import { registerCreateBookTool } from '../../../src/tools/db/books/create-book'
import { registerUpdateBookTool } from '../../../src/tools/db/books/update-book'
import { registerCreateMovieTool } from '../../../src/tools/db/movies/create-movie'
import { registerUpdateMovieTool } from '../../../src/tools/db/movies/update-movie'
import { registerCreateVideoGameTool } from '../../../src/tools/db/videogames/create-videogame'
import { registerListVideoGamesTool } from '../../../src/tools/db/videogames/list-videogames'
import { registerUpdateVideoGameTool } from '../../../src/tools/db/videogames/update-videogame'

const db = prisma as any

function handlerOf(register: (server: any) => void) {
    const fake: any = {}
    fake.registerTool = (_name: string, _cfg: any, handler: any) => {
        fake.handler = handler
    }
    register(fake)
    return fake.handler as (args: any) => Promise<any>
}

const kinds = [
    {
        kind: 'book',
        model: 'book',
        create: registerCreateBookTool,
        update: registerUpdateBookTool,
        createArgs: { title: 'Dune' },
    },
    {
        kind: 'movie',
        model: 'movie',
        create: registerCreateMovieTool,
        update: registerUpdateMovieTool,
        createArgs: { title: 'Arrival' },
    },
    {
        kind: 'video game',
        model: 'videoGame',
        create: registerCreateVideoGameTool,
        update: registerUpdateVideoGameTool,
        createArgs: { title: 'Outer Wilds', platform: 'PC' },
    },
]

beforeEach(() => vi.clearAllMocks())

describe.each(kinds)('$kind rating and review (#227)', (k) => {
    it('sets a rating and review on create, stamping ratedAt', async () => {
        const create = handlerOf(k.create)
        const result = await create({
            ...k.createArgs,
            rating: 9,
            review: 'Loved it',
        })
        expect(result.isError).toBeFalsy()
        const { data } = db[k.model].create.mock.calls[0][0]
        expect(data.rating).toBe(9)
        expect(data.review).toBe('Loved it')
        expect(data.ratedAt).toBeInstanceOf(Date)
    })

    it('leaves the rating out on create when none is given', async () => {
        const create = handlerOf(k.create)
        await create(k.createArgs)
        const { data } = db[k.model].create.mock.calls[0][0]
        expect(data.rating ?? null).toBeNull()
        expect(data.ratedAt ?? null).toBeNull()
    })

    it('changes a rating on update', async () => {
        const update = handlerOf(k.update)
        await update({ id: 1, rating: 6, review: 'Better second time' })
        const { data } = db[k.model].update.mock.calls[0][0]
        expect(data).toMatchObject({ rating: 6, review: 'Better second time' })
        expect(data.ratedAt).toBeInstanceOf(Date)
    })

    it('clears a rating, its date and the review with null', async () => {
        const update = handlerOf(k.update)
        await update({ id: 1, rating: null, review: null })
        const { data } = db[k.model].update.mock.calls[0][0]
        expect(data).toMatchObject({
            rating: null,
            ratedAt: null,
            review: null,
        })
    })

    it('leaves the rating alone on an update that does not mention it', async () => {
        const update = handlerOf(k.update)
        await update({ id: 1, title: 'Renamed' })
        const { data } = db[k.model].update.mock.calls[0][0]
        expect(data).not.toHaveProperty('rating')
        expect(data).not.toHaveProperty('ratedAt')
        expect(data).not.toHaveProperty('review')
    })

    it.each([0, 11, 2.5])(
        'rejects a rating of %s without writing',
        async (rating) => {
            const create = handlerOf(k.create)
            const update = handlerOf(k.update)

            const created = await create({ ...k.createArgs, rating })
            const updated = await update({ id: 1, rating })

            for (const result of [created, updated]) {
                expect(result.isError).toBe(true)
                expect(result.content[0].text).toMatch(/Invalid rating/)
            }
            expect(db[k.model].create).not.toHaveBeenCalled()
            expect(db[k.model].update).not.toHaveBeenCalled()
        },
    )
})

describe('list-videogames', () => {
    it('applies the minRating filter it already advertised', async () => {
        const list = handlerOf(registerListVideoGamesTool)
        await list({ minRating: 7 })
        const { where } = db.videoGame.findMany.mock.calls[0][0]
        expect(where.rating).toEqual({ gte: 7 })
    })
})
