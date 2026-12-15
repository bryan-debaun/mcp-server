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

// Video games served by the factory (#230): the real app, routes, tools, use
// cases and rules over the in-memory repository. These pin the published
// contract the factory reproduces, the platform rule, the names this kind has
// always used, and the rating rules #227 gave it.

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
import { createHttpApp } from '../../../src/http/server'
import type { VideoGameRepository } from '../../../src/kinds/videogames/domain'
import { createMemoryVideoGameRepository } from '../../../src/kinds/videogames/memory-repository'
import { registerTools } from '../../../src/tools/index'

const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

let repo: VideoGameRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

function services() {
    const forwarding: VideoGameRepository = {
        list: (...a) => repo.list(...a),
        count: (...a) => repo.count(...a),
        get: (...a) => repo.get(...a),
        create: (...a) => repo.create(...a),
        update: (...a) => repo.update(...a),
        delete: (...a) => repo.delete(...a),
    }
    return createServices({
        clock,
        kinds: { videogame: forwarding },
    })
}

beforeAll(async () => {
    app = await createHttpApp({ services: services() })
})

beforeEach(() => {
    repo = createMemoryVideoGameRepository(clock)
})

const admin = { Authorization: 'Bearer t' }
const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const create = (body: object) =>
    request(app).post('/api/videogames').set(admin).send(body)
const update = (id: number, body: object) =>
    request(app)
        .put(`/api/videogames/${id}`)
        .set(admin)
        .send({ id, ...body })

describe('Video games over REST', () => {
    it('creates a game', async () => {
        const res = await create({
            title: 'Outer Wilds',
            platforms: ['PC'],
            status: 'Completed',
            rating: 9,
            review: 'Loved it',
        })
        expect(res.status, JSON.stringify(res.body)).toBe(201)
        expect(res.body).toEqual({
            id: 1,
            title: 'Outer Wilds',
            platforms: ['PC'],
            status: 'COMPLETED',
            statusLabel: 'Completed',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            rating: 9,
            review: 'Loved it',
            ratedAt: NOW.toISOString(),
        })
    })

    it('requires its platforms', async () => {
        expect((await create({ title: 'Outer Wilds' })).status).toBe(400)
    })

    describe('platforms (#233)', () => {
        it('takes the set, in a fixed order', async () => {
            const res = await create({
                title: 'Hades',
                platforms: ['PC', 'PlayStation'],
            })
            expect(res.status, JSON.stringify(res.body)).toBe(201)
            expect(res.body.platforms).toEqual(['PlayStation', 'PC'])
            expect(res.body).not.toHaveProperty('platform')
        })

        it('refuses the singular platform, removed in 2.0', async () => {
            const { body: game } = await create({
                title: 'Hades',
                platforms: ['PC'],
            })
            expect(
                (await create({ title: 'Hades', platform: 'PC' })).status,
            ).toBe(400)
            expect((await update(game.id, { platform: 'Xbox' })).status).toBe(
                400,
            )
        })

        it('refuses an empty set or an unknown platform in it', async () => {
            expect(
                (await create({ title: 'Hades', platforms: [] })).status,
            ).toBe(400)
            expect(
                (await create({ title: 'Hades', platforms: ['Wii'] })).status,
            ).toBe(400)
        })

        it('replaces the set on update', async () => {
            const { body: game } = await create({
                title: 'Hades',
                platforms: ['PlayStation', 'PC'],
            })
            const both = await update(game.id, { platforms: ['Xbox', 'PC'] })
            expect(both.body.platforms).toEqual(['Xbox', 'PC'])
            const one = await update(game.id, { platforms: ['PlayStation'] })
            expect(one.body.platforms).toEqual(['PlayStation'])
            const untouched = await update(game.id, { title: 'Hades II' })
            expect(untouched.body.platforms).toEqual(['PlayStation'])
        })

        it('still filters by one platform, among several', async () => {
            await create({ title: 'Hades', platforms: ['PlayStation', 'PC'] })
            await create({ title: 'Halo', platforms: ['Xbox'] })
            const res = await read('/api/videogames?platform=PC')
            expect(
                res.body.videoGames.map((g: { title: string }) => g.title),
            ).toEqual(['Hades'])
        })
    })

    it.each([0, 11, 2.5])(
        'rejects a rating of %s on create and update',
        async (rating) => {
            const { body: game } = await create({
                title: 'A',
                platforms: ['PC'],
            })
            const created = await create({
                title: 'B',
                platforms: ['PC'],
                rating,
            })
            const updated = await update(game.id, { rating })
            expect(created.status).toBe(400)
            expect(updated.status).toBe(400)
            expect(updated.body.error).toMatch(/Invalid rating/)
        },
    )

    it('changes a rating on update, and clears it with null', async () => {
        const { body: game } = await create({ title: 'A', platforms: ['PC'] })
        const rated = await update(game.id, { rating: 6, review: 'Fine' })
        expect(rated.body).toMatchObject({
            rating: 6,
            review: 'Fine',
            ratedAt: NOW.toISOString(),
        })
        const cleared = await update(game.id, { rating: null, review: null })
        expect(cleared.body).toMatchObject({
            rating: null,
            ratedAt: null,
            review: null,
        })
    })

    it('leaves the rating alone on an update that does not mention it', async () => {
        const { body: game } = await create({
            title: 'A',
            platforms: ['PC'],
            rating: 7,
        })
        const renamed = await update(game.id, { title: 'Renamed' })
        expect(renamed.body).toMatchObject({ title: 'Renamed', rating: 7 })
    })

    it('lists under videoGames, filtering by platform and minRating', async () => {
        await create({ title: 'Halo', platforms: ['Xbox'], rating: 8 })
        await create({ title: 'Forza', platforms: ['Xbox'], rating: 3 })
        await create({ title: 'Doom', platforms: ['PC'], rating: 9 })

        const res = await read('/api/videogames?platform=Xbox&minRating=7')
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body.videoGames.map((g: any) => g.title)).toEqual(['Halo'])
        expect(res.body.total).toBe(1)

        // An empty platform means no filter.
        const all = await read('/api/videogames?platform=')
        expect(all.body.total).toBe(3)
    })

    it('answers a duplicate IGDB id with 400', async () => {
        await create({ title: 'A', platforms: ['PC'], igdbId: '1234' })
        const res = await create({
            title: 'B',
            platforms: ['PC'],
            igdbId: '1234',
        })
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('IGDB ID already exists')
    })

    it('answers a missing game with 404 "Video game not found"', async () => {
        const res = await read('/api/videogames/999')
        expect(res.status).toBe(404)
        expect(res.body.error).toBe('Video game not found')
    })

    it('deletes a game', async () => {
        const { body: game } = await create({ title: 'A', platforms: ['PC'] })
        const res = await request(app)
            .delete(`/api/videogames/${game.id}`)
            .set(admin)
        expect(res.body).toEqual({ success: true })
    })
})

describe('Video games over MCP', () => {
    function tools() {
        const registered = new Map<string, { config: any; handler: any }>()
        const server: any = {
            registerTool: (name: string, config: any, handler: any) =>
                registered.set(name, { config, handler }),
        }
        registerTools(server, services())
        return registered
    }

    it('keeps the tool names and titles it has always had', () => {
        const t = tools()
        expect(t.get('create-videogame')!.config).toMatchObject({
            title: 'Create VideoGame',
            description: 'Create a new video game (admin only)',
        })
        expect(t.get('list-videogames')!.config).toMatchObject({
            title: 'List VideoGames',
            description: 'List video games with optional filters (public)',
        })
    })

    it('creates a game and normalises its status', async () => {
        const result = await tools()
            .get('create-videogame')!
            .handler({
                title: 'My Game',
                platforms: ['PC'],
                status: 'Completed',
            })
        expect(result.structuredContent).toMatchObject({
            title: 'My Game',
            status: 'COMPLETED',
        })
    })

    it('rejects an out-of-range rating without writing', async () => {
        const result = await tools()
            .get('create-videogame')!
            .handler({ title: 'A', platforms: ['PC'], rating: 11 })
        expect(result.isError).toBe(true)
        expect(await repo.list({}, { limit: 50, offset: 0 })).toEqual([])
    })

    it('lists under videoGames and returns a deleted game under game', async () => {
        const t = tools()
        await t
            .get('create-videogame')!
            .handler({ title: 'A', platforms: ['PC'] })
        const listed = await t.get('list-videogames')!.handler({ minRating: 1 })
        expect(listed.structuredContent).toMatchObject({
            videoGames: [],
            total: 0,
        })
        const deleted = await t.get('delete-videogame')!.handler({ id: 1 })
        expect(deleted.structuredContent).toMatchObject({
            message: 'VideoGame deleted successfully',
            game: { id: 1, title: 'A' },
        })
    })
})
