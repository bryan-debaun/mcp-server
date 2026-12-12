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

// Pin the gateway key, as production has one. Without this the read tests
// depended on the machine: config.ts loads a developer's .env.local (which sets
// MCP_API_KEY, so unauthenticated reads 401) while CI has none (so the api_key
// check is a no-op). vi.hoisted runs before the imports below, so before
// config.ts parses the environment; dotenv never overrides a variable that is
// already set, so this value wins over .env.local.
const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})

afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

vi.mock('../../src/auth/jwt.js', () => ({
    verifyAccessToken: vi.fn(),
    resolveAppRole: vi.fn(),
}))

const book = {
    id: 7,
    title: 'Dune',
    status: 'NOT_STARTED',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    rating: 9,
    review: 'Great',
    ratedAt: '2026-01-02T00:00:00.000Z',
}

vi.mock('../../src/tools/local.js', () => ({
    callTool: vi.fn(async (name: string) => {
        if (name === 'create-book' || name === 'update-book') return book
        if (name === 'delete-book') return {}
        if (name === 'get-book')
            return { ...book, authors: [{ id: 1, name: 'FH' }] }
        return { books: [], total: 0 }
    }),
}))

import { resolveAppRole, verifyAccessToken } from '../../src/auth/jwt.js'
import { createHttpApp } from '../../src/http/server.js'
import { callTool } from '../../src/tools/local.js'

const mockCallTool = callTool as unknown as ReturnType<typeof vi.fn>
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp()
})

beforeEach(() => {
    mockCallTool.mockClear()
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

describe('Books routes (Zod-first, #218)', () => {
    it('POST /api/books accepts rating and review and passes them to the tool', async () => {
        asAdmin()
        const res = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: 'Dune', rating: 9, review: 'Great' })
        expect(res.status).toBe(201)
        expect(mockCallTool).toHaveBeenCalledWith(
            'create-book',
            expect.objectContaining({
                title: 'Dune',
                rating: 9,
                review: 'Great',
                createdBy: 3,
            }),
        )
    })

    it('PUT /api/books/:id accepts rating and review and passes them to the tool', async () => {
        asAdmin()
        const res = await request(app)
            .put('/api/books/7')
            .set('Authorization', 'Bearer t')
            .send({ rating: 4, review: 'Meh' })
        expect(res.status).toBe(200)
        expect(mockCallTool).toHaveBeenCalledWith('update-book', {
            id: 7,
            rating: 4,
            review: 'Meh',
        })
    })

    it('rejects an unknown property on create and update (400)', async () => {
        asAdmin()
        const create = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x', bogus: 1 })
        expect(create.status).toBe(400)
        const update = await request(app)
            .put('/api/books/7')
            .set('Authorization', 'Bearer t')
            .send({ bogus: 1 })
        expect(update.status).toBe(400)
        expect(mockCallTool).not.toHaveBeenCalled()
    })

    it('rejects an empty title on create (400)', async () => {
        asAdmin()
        const res = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: '' })
        expect(res.status).toBe(400)
        expect(res.body).toEqual({ error: 'title is required' })
    })

    it('requires an admin token to write', async () => {
        const res = await request(app).post('/api/books').send({ title: 'x' })
        expect(res.status).toBe(401)
        expect(mockCallTool).not.toHaveBeenCalled()
    })

    it('rejects a read without the gateway key (401)', async () => {
        const missing = await request(app).get('/api/books')
        expect(missing.status).toBe(401)
        const wrong = await request(app)
            .get('/api/books/7')
            .set('X-Mcp-Api-Key', 'not-the-key')
        expect(wrong.status).toBe(401)
        expect(mockCallTool).not.toHaveBeenCalled()
    })

    it('coerces list query parameters before calling the tool', async () => {
        const res = await request(app)
            .get('/api/books?limit=10&offset=5&minRating=7.5&status=COMPLETED')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(200)
        expect(mockCallTool).toHaveBeenCalledWith('list-books', {
            limit: 10,
            offset: 5,
            minRating: 7.5,
            status: 'COMPLETED',
        })
    })

    it('GET /api/books/:id returns the book with authors', async () => {
        const res = await request(app)
            .get('/api/books/7')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(200)
        expect(res.body.authors).toEqual([{ id: 1, name: 'FH' }])
        expect(mockCallTool).toHaveBeenCalledWith('get-book', { id: 7 })
    })

    it('rejects a non-numeric id (400)', async () => {
        const res = await request(app)
            .get('/api/books/abc')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(400)
        expect(mockCallTool).not.toHaveBeenCalled()
    })

    it('DELETE /api/books/:id returns { success: true }', async () => {
        asAdmin()
        const res = await request(app)
            .delete('/api/books/7')
            .set('Authorization', 'Bearer t')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ success: true })
    })

    it('maps a tool "not found" to 404 and a duplicate ISBN to 400', async () => {
        asAdmin()
        mockCallTool.mockRejectedValueOnce(new Error('Book not found'))
        const missing = await request(app)
            .put('/api/books/99')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x' })
        expect(missing.status).toBe(404)

        mockCallTool.mockRejectedValueOnce(
            new Error('Unique constraint failed'),
        )
        const dup = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x', isbn: '1' })
        expect(dup.status).toBe(400)
        expect(dup.body).toEqual({ error: 'ISBN already exists' })
    })
})
