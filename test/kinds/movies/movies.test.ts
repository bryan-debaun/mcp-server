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

// Movies served by the factory (#229): the real app, routes, tools, use cases
// and rules over the in-memory repository. No database, no tool mocks. These
// pin the published Movies contract (which the factory reproduces exactly)
// and the rating rules #227 gave it.

const gatewayKey = vi.hoisted(() => {
    const previous = process.env.MCP_API_KEY
    process.env.MCP_API_KEY = 'test-gateway-key'
    return { value: 'test-gateway-key', previous }
})

afterAll(() => {
    if (gatewayKey.previous === undefined) delete process.env.MCP_API_KEY
    else process.env.MCP_API_KEY = gatewayKey.previous
})

vi.mock('../../../src/auth/jwt', () => ({
    verifyAccessToken: vi.fn(async () => ({ sub: '3' })),
    resolveAppRole: vi.fn(async () => ({ role: 'admin', isAdmin: true })),
}))

import { createServices } from '../../../src/composition'
import { UnavailableError } from '../../../src/domain/errors'
import { createHttpApp } from '../../../src/http/server'
import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'
import type { MovieRepository } from '../../../src/kinds/movies/domain'
import { createMemoryMovieRepository } from '../../../src/kinds/movies/memory-repository'
import { logger } from '../../../src/logger'
import { registerTools } from '../../../src/tools/index'

const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

let repo: MovieRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

/** Services whose movie repository is whatever `repo` is right now. */
function services(movies: () => MovieRepository = () => repo) {
    const forwarding: MovieRepository = {
        list: (...a) => movies().list(...a),
        get: (...a) => movies().get(...a),
        create: (...a) => movies().create(...a),
        update: (...a) => movies().update(...a),
        delete: (...a) => movies().delete(...a),
    }
    return createServices({
        books: createMemoryBookRepository(clock),
        clock,
        kinds: { movie: forwarding },
    })
}

beforeAll(async () => {
    app = await createHttpApp({ services: services() })
})

beforeEach(() => {
    repo = createMemoryMovieRepository(clock)
})

const admin = { Authorization: 'Bearer t' }
const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const create = (body: object) =>
    request(app).post('/api/movies').set(admin).send(body)

describe('Movies over REST', () => {
    it('creates a movie, normalising a status label and stamping the rating', async () => {
        const res = await create({
            title: 'Arrival',
            status: 'In progress',
            rating: 9,
            review: 'Loved it',
        })
        expect(res.status, JSON.stringify(res.body)).toBe(201)
        expect(res.body).toEqual({
            id: 1,
            title: 'Arrival',
            status: 'IN_PROGRESS',
            statusLabel: 'In progress',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            rating: 9,
            review: 'Loved it',
            ratedAt: NOW.toISOString(),
        })
    })

    it('omits absent optional fields rather than sending null', async () => {
        const { body } = await create({ title: 'Arrival' })
        expect(body).not.toHaveProperty('description')
        expect(body).not.toHaveProperty('imdbId')
        expect(body).not.toHaveProperty('releasedAt')
        expect(body).toMatchObject({
            rating: null,
            review: null,
            ratedAt: null,
        })
    })

    it('rejects fields the contract does not declare', async () => {
        const res = await create({ title: 'Arrival', director: 'Villeneuve' })
        expect(res.status).toBe(400)
    })

    it.each([0, 11, 2.5])('rejects a rating of %s with 400', async (rating) => {
        const res = await create({ title: 'Arrival', rating })
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/Invalid rating/)
    })

    it('rejects an unparseable release date with 400', async () => {
        const res = await create({ title: 'Arrival', releasedAt: 'soon' })
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/Invalid releasedAt/)
    })

    it('answers a duplicate IMDb id with 400', async () => {
        await create({ title: 'Arrival', imdbId: 'tt2543164' })
        const res = await create({ title: 'Again', imdbId: 'tt2543164' })
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('IASN or IMDB ID already exists')
    })

    it('updates the movie in the path; the body must carry an id, as published', async () => {
        const { body: movie } = await create({ title: 'Arrival', rating: 6 })

        const withoutId = await request(app)
            .put(`/api/movies/${movie.id}`)
            .set(admin)
            .send({ rating: 7 })
        expect(withoutId.status).toBe(400)

        const changed = await request(app)
            .put(`/api/movies/${movie.id}`)
            .set(admin)
            .send({ id: 999, rating: 8, status: 'COMPLETED' })
        expect(changed.status).toBe(200)
        expect(changed.body).toMatchObject({
            id: movie.id,
            rating: 8,
            status: 'COMPLETED',
        })
    })

    it('clears a rating, its date and the review with null', async () => {
        const { body: movie } = await create({
            title: 'Arrival',
            rating: 9,
            review: 'Loved it',
        })
        const res = await request(app)
            .put(`/api/movies/${movie.id}`)
            .set(admin)
            .send({ id: movie.id, rating: null, review: null })
        expect(res.body).toMatchObject({
            rating: null,
            ratedAt: null,
            review: null,
        })
    })

    it('lists with the status, minRating and paging filters', async () => {
        await create({ title: 'Dune', status: 'COMPLETED', rating: 8 })
        await create({ title: 'Cats', status: 'COMPLETED', rating: 2 })
        await create({ title: 'Tenet', rating: 9 })

        const res = await read('/api/movies?status=COMPLETED&minRating=7')
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body.movies.map((m: any) => m.title)).toEqual(['Dune'])
        expect(res.body.total).toBe(1)

        const page = await read('/api/movies?limit=1&offset=1')
        expect(page.body.movies.map((m: any) => m.title)).toEqual(['Cats'])
    })

    it('answers a missing movie with 404', async () => {
        const res = await read('/api/movies/999')
        expect(res.status).toBe(404)
        expect(res.body.error).toBe('Movie not found')
    })

    it('deletes a movie', async () => {
        const { body: movie } = await create({ title: 'Arrival' })
        const res = await request(app)
            .delete(`/api/movies/${movie.id}`)
            .set(admin)
        expect(res.body).toEqual({ success: true })
        expect((await read(`/api/movies/${movie.id}`)).status).toBe(404)
    })

    it('answers 503, not an empty list, when the database is unavailable', async () => {
        const down = await createHttpApp({
            services: services(() => ({
                ...createMemoryMovieRepository(clock),
                list: async () => {
                    throw new UnavailableError('DATABASE_URL not configured')
                },
            })),
        })
        const res = await request(down)
            .get('/api/movies')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(503)
    })

    it('audits a write as a movie, from the registry', async () => {
        const info = vi.spyOn(logger, 'info').mockImplementation(() => {})
        try {
            await create({ title: 'Arrival' })
            const entry = info.mock.calls
                .map((call) => call[0] as any)
                .find((ctx) => ctx?.audit === true)
            expect(entry).toMatchObject({
                action: 'create',
                entityType: 'movie',
                entityId: 1,
            })
        } finally {
            info.mockRestore()
        }
    })
})

describe('Movies over MCP', () => {
    function tools() {
        const handlers = new Map<string, (args: any) => Promise<any>>()
        const server: any = {
            registerTool: (name: string, _config: unknown, handler: any) =>
                handlers.set(name, handler),
        }
        registerTools(server, services())
        return handlers
    }

    it('creates a movie and normalises its status', async () => {
        const result = await tools().get('create-movie')!({
            title: 'My Movie',
            status: 'In progress',
        })
        expect(result.structuredContent).toMatchObject({
            title: 'My Movie',
            status: 'IN_PROGRESS',
        })
    })

    it('rejects an out-of-range rating without writing', async () => {
        const t = tools()
        const created = await t.get('create-movie')!({
            title: 'Arrival',
            rating: 11,
        })
        expect(created.isError).toBe(true)
        expect(created.content[0].text).toMatch(/Invalid rating/)
        expect(await repo.list({}, { limit: 50, offset: 0 })).toEqual([])
    })

    it('applies minRating on list', async () => {
        const t = tools()
        await t.get('create-movie')!({ title: 'Dune', rating: 8 })
        await t.get('create-movie')!({ title: 'Cats', rating: 2 })
        const listed = await t.get('list-movies')!({ minRating: 7 })
        expect(
            listed.structuredContent.movies.map((m: any) => m.title),
        ).toEqual(['Dune'])
    })

    it('returns the deleted movie with a message', async () => {
        const t = tools()
        await t.get('create-movie')!({ title: 'Arrival' })
        const deleted = await t.get('delete-movie')!({ id: 1 })
        expect(deleted.structuredContent).toMatchObject({
            message: 'Movie deleted successfully',
            movie: { id: 1, title: 'Arrival' },
        })
    })
})
