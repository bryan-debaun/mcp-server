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

vi.mock('../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(),
    resolveAppRole: vi.fn(),
}))

import { resolveAppRole, verifyAccessToken } from '../../src/auth/jwt'
import { createServices } from '../../src/composition'
import { UnavailableError } from '../../src/domain/errors'
import { createHttpApp } from '../../src/http/server'
import type { BookRepository } from '../../src/kinds/books/domain'
import {
    createMemoryBookRepository,
    type MemoryBookRepository,
} from '../../src/kinds/books/memory-repository'

// The real routes, use cases and rules over an in-memory repository (#228;
// built by the resource factory since #230): no database and no tool mocks.
const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

let repo: MemoryBookRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

async function appOver(books: BookRepository) {
    return createHttpApp({
        services: createServices({ clock, kinds: { book: books } }),
    })
}

beforeAll(async () => {
    // One app for the suite; each test gets a fresh repository through it.
    app = await appOver({
        list: (...a) => repo.list(...a),
        count: (...a) => repo.count(...a),
        get: (...a) => repo.get(...a),
        create: (...a) => repo.create(...a),
        update: (...a) => repo.update(...a),
        delete: (...a) => repo.delete(...a),
    })
})

beforeEach(() => {
    repo = createMemoryBookRepository(clock)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)

async function seedBook(over: Record<string, unknown> = {}) {
    asAdmin()
    const res = await request(app)
        .post('/api/books')
        .set('Authorization', 'Bearer t')
        .send({ title: 'Dune', ...over })
    expect(res.status).toBe(201)
    return res.body
}

describe('Books routes (Zod-first, #218; repository-backed, #228)', () => {
    it('POST /api/books stores rating and review, and answers 201 with the book', async () => {
        const author = repo.addAuthor('Frank Herbert')
        const book = await seedBook({
            rating: 9,
            review: 'Great',
            authorIds: [author],
        })
        expect(book).toMatchObject({
            title: 'Dune',
            status: 'NOT_STARTED',
            rating: 9,
            review: 'Great',
            ratedAt: NOW.toISOString(),
            authors: [{ id: author, name: 'Frank Herbert' }],
        })
        await expect(repo.get(book.id)).resolves.toMatchObject({ rating: 9 })
    })

    it('PUT /api/books/:id changes only what it is sent', async () => {
        const book = await seedBook({ description: 'Spice', rating: 9 })
        const res = await request(app)
            .put(`/api/books/${book.id}`)
            .set('Authorization', 'Bearer t')
            .send({ rating: 4, review: 'Meh' })
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({
            description: 'Spice',
            rating: 4,
            review: 'Meh',
        })
    })

    it('PUT clears a rating and review with null', async () => {
        const book = await seedBook({ rating: 9, review: 'Great' })
        const res = await request(app)
            .put(`/api/books/${book.id}`)
            .set('Authorization', 'Bearer t')
            .send({ rating: null, review: null })
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({
            rating: null,
            review: null,
            ratedAt: null,
        })
    })

    it.each([0, 11, 2.5])(
        'rejects a rating of %s (400) and stores nothing',
        async (rating) => {
            asAdmin()
            const res = await request(app)
                .post('/api/books')
                .set('Authorization', 'Bearer t')
                .send({ title: 'x', rating })
            expect(res.status).toBe(400)
            await expect(
                repo.list({}, { limit: 10, offset: 0 }),
            ).resolves.toEqual([])
        },
    )

    it('rejects an unknown property on create and update (400)', async () => {
        const book = await seedBook()
        const create = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x', bogus: 1 })
        expect(create.status).toBe(400)
        const update = await request(app)
            .put(`/api/books/${book.id}`)
            .set('Authorization', 'Bearer t')
            .send({ bogus: 1 })
        expect(update.status).toBe(400)
    })

    it('rejects an empty title on create (400)', async () => {
        asAdmin()
        const res = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: '' })
        expect(res.status).toBe(400)
        expect(res.body).toEqual({ error: 'Invalid title: must not be empty' })
    })

    it('rejects an unknown author (400)', async () => {
        asAdmin()
        const res = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x', authorIds: [42] })
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/Invalid authorIds/)
    })

    it('requires an admin token to write', async () => {
        const res = await request(app).post('/api/books').send({ title: 'x' })
        expect(res.status).toBe(401)
    })

    it('rejects a read without the gateway key (401)', async () => {
        const missing = await request(app).get('/api/books')
        expect(missing.status).toBe(401)
        const wrong = await request(app)
            .get('/api/books/7')
            .set('X-Mcp-Api-Key', 'not-the-key')
        expect(wrong.status).toBe(401)
    })

    it('coerces and applies the list query parameters', async () => {
        await seedBook({ title: 'Low', rating: 5, status: 'COMPLETED' })
        await seedBook({ title: 'High', rating: 8, status: 'COMPLETED' })
        await seedBook({ title: 'Unread' })

        const res = await read(
            '/api/books?limit=10&offset=0&minRating=6&status=COMPLETED',
        )
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ total: 1, limit: 10, offset: 0 })
        expect(res.body.books.map((b: any) => b.title)).toEqual(['High'])

        // A rating is a whole number from 1 to 10, and so is the filter (#233).
        for (const minRating of ['7.5', '0', '11']) {
            expect(
                (await read(`/api/books?minRating=${minRating}`)).status,
            ).toBe(400)
        }
    })

    it('counts every match, not just the page, for paging (#275)', async () => {
        await seedBook({ title: 'One', status: 'COMPLETED' })
        await seedBook({ title: 'Two', status: 'COMPLETED' })
        await seedBook({ title: 'Three', status: 'COMPLETED' })
        await seedBook({ title: 'Unread' })

        const res = await read('/api/books?status=COMPLETED&limit=1&offset=1')
        expect(res.status).toBe(200)
        // `total` stays the page's size; `count` is what a client pages with.
        expect(res.body).toMatchObject({ total: 1, count: 3 })
        expect(res.body.books).toHaveLength(1)
    })

    it('GET /api/books/:id returns the book with authors', async () => {
        const author = repo.addAuthor('FH')
        const book = await seedBook({ authorIds: [author] })
        const res = await read(`/api/books/${book.id}`)
        expect(res.status).toBe(200)
        expect(res.body.authors).toEqual([{ id: author, name: 'FH' }])
    })

    it('rejects a non-numeric id (400)', async () => {
        const res = await read('/api/books/abc')
        expect(res.status).toBe(400)
    })

    it('DELETE /api/books/:id returns { success: true } and removes the book', async () => {
        const book = await seedBook()
        const res = await request(app)
            .delete(`/api/books/${book.id}`)
            .set('Authorization', 'Bearer t')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ success: true })
        expect((await read(`/api/books/${book.id}`)).status).toBe(404)
    })

    it('answers 404 for a missing book and 400 for a duplicate ISBN', async () => {
        asAdmin()
        const missing = await request(app)
            .put('/api/books/99')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x' })
        expect(missing.status).toBe(404)
        expect(missing.body).toEqual({ error: 'Book not found' })

        await seedBook({ isbn: '9780441013593' })
        const dup = await request(app)
            .post('/api/books')
            .set('Authorization', 'Bearer t')
            .send({ title: 'x', isbn: '9780441013593' })
        expect(dup.status).toBe(400)
        expect(dup.body).toEqual({ error: 'ISBN already exists' })
    })

    it('answers 503, not an empty list, when the database is unavailable', async () => {
        const down = await appOver({
            ...createMemoryBookRepository(),
            list: async () => {
                throw new UnavailableError('DATABASE_URL not configured')
            },
        })
        const res = await request(down)
            .get('/api/books')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(503)
        expect(res.body).not.toHaveProperty('books')
    })
})
