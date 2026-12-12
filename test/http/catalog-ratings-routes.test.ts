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

// The REST side of #227 for video games: rating/review accepted on create and
// update, bounded to 1-10, and minRating passed through on list. Movies are
// served by the resource factory now (#229): test/kinds/movies/movies.test.ts.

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
        if (name.startsWith('list-videogames'))
            return { videoGames: [], total: 0 }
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

    it.each([0, 11, 2.5])(
        "maps the tool's rejection of a rating of %s to 400, not 500",
        async (rating) => {
            // The bound is enforced by the tool, not published in the spec
            // (see src/tools/db/rating.ts), so the controller has to report
            // the tool's rejection as a bad request on create and update.
            const invalid = new Error(
                'Invalid rating: must be a whole number from 1 to 10',
            )
            mockCallTool.mockRejectedValueOnce(invalid)
            const create = await request(app)
                .post(k.path)
                .set('Authorization', 'Bearer t')
                .send({ ...k.createBody, rating })
            mockCallTool.mockRejectedValueOnce(invalid)
            const update = await request(app)
                .put(`${k.path}/3`)
                .set('Authorization', 'Bearer t')
                .send({ id: 3, rating })
            expect(create.status).toBe(400)
            expect(update.status).toBe(400)
            expect(mockCallTool).toHaveBeenCalledTimes(2)
        },
    )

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

// Book and movie ratings over HTTP are covered against in-memory repositories:
// books-routes.test.ts (#228) and test/kinds/movies/movies.test.ts (#229).
