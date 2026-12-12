import request from 'supertest'
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

// The REST side of #227: movies and video games accept rating/review on
// create and update, every kind bounds the rating to 1-10, and the list
// endpoints pass minRating through. Same harness as books-routes.test.ts.

const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})

afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

vi.mock('../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(),
    resolveAppRole: vi.fn(),
}))

const item = {
    id: 3,
    title: 'Arrival',
    status: 'COMPLETED',
    platform: 'PC',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    rating: 9,
    review: 'Loved it',
    ratedAt: '2026-01-02T00:00:00.000Z',
}

vi.mock('../../src/tools/local', () => ({
    callTool: vi.fn(async (name: string) => {
        if (name.startsWith('list-movies')) return { movies: [], total: 0 }
        if (name.startsWith('list-videogames'))
            return { videoGames: [], total: 0 }
        if (name.startsWith('list-books')) return { books: [], total: 0 }
        return item
    }),
}))

import { resolveAppRole, verifyAccessToken } from '../../src/auth/jwt'
import { createHttpApp } from '../../src/http/server'
import { callTool } from '../../src/tools/local'

const mockCallTool = callTool as unknown as ReturnType<typeof vi.fn>
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp()
})

beforeEach(() => {
    mockCallTool.mockClear()
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
})

const kinds = [
    {
        kind: 'movies',
        path: '/api/movies',
        tool: 'movie',
        list: 'list-movies',
        createBody: { title: 'Arrival' },
    },
    {
        kind: 'video games',
        path: '/api/videogames',
        tool: 'videogame',
        list: 'list-videogames',
        createBody: { title: 'Outer Wilds', platform: 'PC' },
    },
]

describe.each(kinds)('$kind ratings over HTTP (#227)', (k) => {
    it('POST accepts rating and review and passes them to the tool', async () => {
        const res = await request(app)
            .post(k.path)
            .set('Authorization', 'Bearer t')
            .send({ ...k.createBody, rating: 9, review: 'Loved it' })
        expect(res.status).toBe(201)
        expect(mockCallTool).toHaveBeenCalledWith(
            `create-${k.tool}`,
            expect.objectContaining({ rating: 9, review: 'Loved it' }),
        )
    })

    it('PUT accepts a new rating, and null to clear it', async () => {
        const set = await request(app)
            .put(`${k.path}/3`)
            .set('Authorization', 'Bearer t')
            .send({ id: 3, rating: 6 })
        expect(set.status).toBe(200)
        expect(mockCallTool).toHaveBeenLastCalledWith(
            `update-${k.tool}`,
            expect.objectContaining({ id: 3, rating: 6 }),
        )

        const clear = await request(app)
            .put(`${k.path}/3`)
            .set('Authorization', 'Bearer t')
            .send({ id: 3, rating: null, review: null })
        expect(clear.status).toBe(200)
        expect(mockCallTool).toHaveBeenLastCalledWith(
            `update-${k.tool}`,
            expect.objectContaining({ id: 3, rating: null, review: null }),
        )
    })

    it.each([0, 11])(
        'rejects a rating of %s with 400 before the tool runs',
        async (rating) => {
            const create = await request(app)
                .post(k.path)
                .set('Authorization', 'Bearer t')
                .send({ ...k.createBody, rating })
            const update = await request(app)
                .put(`${k.path}/3`)
                .set('Authorization', 'Bearer t')
                .send({ id: 3, rating })
            expect(create.status).toBe(400)
            expect(update.status).toBe(400)
            expect(mockCallTool).not.toHaveBeenCalled()
        },
    )

    it("maps the tool's own rating rejection to 400, not 500", async () => {
        // TSOA's validator bounds the range but not integer-ness; the tool
        // catches 2.5, and the controller must report that as a bad request.
        mockCallTool.mockRejectedValueOnce(
            new Error('Invalid rating: must be a whole number from 1 to 10'),
        )
        const res = await request(app)
            .put(`${k.path}/3`)
            .set('Authorization', 'Bearer t')
            .send({ id: 3, rating: 2.5 })
        expect(res.status).toBe(400)
    })

    it('GET passes minRating through to the tool', async () => {
        const res = await request(app)
            .get(`${k.path}?minRating=7`)
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(mockCallTool).toHaveBeenCalledWith(
            k.list,
            expect.objectContaining({ minRating: 7 }),
        )
    })
})

describe('books ratings over HTTP (#227)', () => {
    it.each([0, 11, 2.5])('rejects a rating of %s with 400', async (rating) => {
        const res = await request(app)
            .put('/api/books/3')
            .set('Authorization', 'Bearer t')
            .send({ rating })
        expect(res.status).toBe(400)
        expect(mockCallTool).not.toHaveBeenCalled()
    })

    it('clears a rating and review with null', async () => {
        const res = await request(app)
            .put('/api/books/3')
            .set('Authorization', 'Bearer t')
            .send({ rating: null, review: null })
        expect(res.status).toBe(200)
        expect(mockCallTool).toHaveBeenCalledWith('update-book', {
            id: 3,
            rating: null,
            review: null,
        })
    })
})
