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

// Pin the gateway key; see books-routes.test.ts for why.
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
import type { ReviewRepository } from '../../src/domain/review'
import { createHttpApp } from '../../src/http/server'
import { kinds } from '../../src/kinds/index'
import type { AnyRepository } from '../../src/kinds/resource-kind'
import {
    memoryKindRepositories,
    memoryReviewRepository,
} from '../support/in-memory-composition'

// The review routes (#238) over in-memory stores for every registered kind:
// the real routes, use cases and rules, no database.
const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

let repos: Record<string, AnyRepository>
let reviews: ReviewRepository
let forwarded: Record<string, AnyRepository>
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    // One app; each test swaps in fresh stores behind these forwarders.
    const forward = (name: string): AnyRepository => ({
        list: (...a) => repos[name].list(...a),
        count: (...a) => repos[name].count(...a),
        get: (...a) => repos[name].get(...a),
        create: (...a) => repos[name].create(...a),
        update: (...a) => repos[name].update(...a),
        delete: (...a) => repos[name].delete(...a),
    })
    forwarded = Object.fromEntries(
        kinds.map((kind) => [kind.name, forward(kind.name)]),
    )
    app = await createHttpApp({
        services: createServices({
            clock,
            kinds: forwarded,
            reviews: {
                list: (...a) => reviews.list(...a),
                add: (...a) => reviews.add(...a),
                update: (...a) => reviews.update(...a),
                delete: (...a) => reviews.delete(...a),
            },
        }),
    })
})

beforeEach(() => {
    repos = memoryKindRepositories(clock)
    reviews = memoryReviewRepository(forwarded, clock)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const write = (method: 'post' | 'patch' | 'delete', path: string) => {
    asAdmin()
    return request(app)[method](path).set('Authorization', 'Bearer t')
}

async function create(segment: string, body: object) {
    const res = await write('post', `/api/${segment}`).send(body)
    expect(res.status).toBe(201)
    return res.body.id as number
}

describe('Review routes (#238)', () => {
    it('every registered kind gets GET and POST /api/{kind}/{id}/reviews', async () => {
        const subjects: [string, string, object][] = [
            ['book', 'books', { title: 'Dune' }],
            ['movie', 'movies', { title: 'Arrival' }],
            ['videogame', 'videogames', { title: 'Hades', platforms: ['PC'] }],
            ['author', 'authors', { name: 'Ursula K. Le Guin' }],
            ['content-creator', 'content-creators', { name: 'A channel' }],
            ['series', 'series', { kind: 'book', title: 'Earthsea' }],
            ['album', 'albums', { title: 'Blue Lines' }],
            ['artist', 'artists', { name: 'Massive Attack' }],
        ]
        for (const [name, segment, body] of subjects) {
            const id = await create(segment, body)
            const added = await write(
                'post',
                `/api/${segment}/${id}/reviews`,
            ).send({ rating: 8, body: `Liked this ${name}` })
            expect(added.status, segment).toBe(201)
            expect(added.body).toEqual({
                id: expect.any(Number),
                subject: name,
                subjectId: id,
                rating: 8,
                body: `Liked this ${name}`,
                reviewedAt: NOW.toISOString(),
                createdAt: NOW.toISOString(),
                updatedAt: NOW.toISOString(),
            })
            const listed = await read(`/api/${segment}/${id}/reviews`)
            expect(listed.status).toBe(200)
            expect(listed.body).toEqual({
                reviews: [added.body],
                limit: 50,
                offset: 0,
            })
        }
        expect(subjects.map(([name]) => name).sort()).toEqual(
            kinds.map((kind) => kind.name).sort(),
        )
    })

    it('keeps history newest first, and takes a backdated reviewedAt', async () => {
        const id = await create('books', { title: 'Dune' })
        const path = `/api/books/${id}/reviews`
        const old = await write('post', path).send({
            rating: 7,
            reviewedAt: '2012-03-01T00:00:00.000Z',
        })
        const reread = await write('post', path).send({
            rating: 9,
            body: 'Better the second time',
        })
        const listed = await read(`${path}?limit=10`)
        expect(listed.body.reviews.map((r: any) => r.id)).toEqual([
            reread.body.id,
            old.body.id,
        ])
        expect(listed.body.reviews[1].reviewedAt).toBe(
            '2012-03-01T00:00:00.000Z',
        )
    })

    it('refuses a review with neither a rating nor text, or a bad rating', async () => {
        const id = await create('movies', { title: 'Arrival' })
        const path = `/api/movies/${id}/reviews`
        const empty = await write('post', path).send({})
        expect(empty.status).toBe(400)
        expect(empty.body.error).toMatch(/rating, some text, or both/)
        expect((await write('post', path).send({ rating: 11 })).status).toBe(
            400,
        )
        expect((await write('post', path).send({ rating: 7.5 })).status).toBe(
            400,
        )
        expect(
            (await write('post', path).send({ rating: 5, extra: 1 })).status,
        ).toBe(400)
        expect(
            (await write('post', path).send({ rating: 5, reviewedAt: 'soon' }))
                .status,
        ).toBe(400)
    })

    it('answers 404 for a subject that does not exist', async () => {
        const res = await write('post', '/api/books/999/reviews').send({
            rating: 5,
        })
        expect(res.status).toBe(404)
        expect(res.body.error).toBe('Book not found')
        expect((await read('/api/authors/999/reviews')).status).toBe(404)
    })

    it('PATCH /api/reviews/{reviewId} edits the given fields; DELETE removes it', async () => {
        const id = await create('authors', { name: 'Octavia Butler' })
        const added = await write('post', `/api/authors/${id}/reviews`).send({
            rating: 6,
            body: 'Early impressions',
        })
        const path = `/api/reviews/${added.body.id}`

        const edited = await write('patch', path).send({ rating: 10 })
        expect(edited.status).toBe(200)
        expect(edited.body).toMatchObject({
            subject: 'author',
            subjectId: id,
            rating: 10,
            body: 'Early impressions',
        })

        const emptied = await write('patch', path).send({
            rating: null,
            body: null,
        })
        expect(emptied.status).toBe(400)

        const deleted = await write('delete', path)
        expect(deleted.status).toBe(200)
        expect(deleted.body).toEqual({ success: true })
        expect((await read(`/api/authors/${id}/reviews`)).body.reviews).toEqual(
            [],
        )
        expect((await write('delete', path)).status).toBe(404)
        expect((await write('patch', path).send({ rating: 3 })).status).toBe(
            404,
        )
    })

    it('reads need the gateway key, writes an admin', async () => {
        const id = await create('books', { title: 'Dune' })
        const path = `/api/books/${id}/reviews`
        expect((await request(app).get(path)).status).toBe(401)
        ;(verifyAccessToken as any).mockResolvedValue({ sub: '4' })
        ;(resolveAppRole as any).mockResolvedValue({
            role: 'user',
            isAdmin: false,
        })
        const res = await request(app)
            .post(path)
            .set('Authorization', 'Bearer t')
            .send({ rating: 5 })
        expect(res.status).toBe(403)
    })
})
