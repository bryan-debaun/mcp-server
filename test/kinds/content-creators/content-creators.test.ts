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

// Content creators served by the factory (#230): the real app, routes, tools,
// use cases and rules over the in-memory repository. These pin the published
// contract the factory reproduces and the names this kind has always used.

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
import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'
import type { ContentCreatorRepository } from '../../../src/kinds/content-creators/domain'
import { createMemoryContentCreatorRepository } from '../../../src/kinds/content-creators/memory-repository'
import { registerTools } from '../../../src/tools/index'

const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

let repo: ContentCreatorRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

function services() {
    const forwarding: ContentCreatorRepository = {
        list: (...a) => repo.list(...a),
        get: (...a) => repo.get(...a),
        create: (...a) => repo.create(...a),
        update: (...a) => repo.update(...a),
        delete: (...a) => repo.delete(...a),
    }
    return createServices({
        books: createMemoryBookRepository(clock),
        clock,
        kinds: { 'content-creator': forwarding },
    })
}

beforeAll(async () => {
    app = await createHttpApp({ services: services() })
})

beforeEach(() => {
    repo = createMemoryContentCreatorRepository(clock)
})

const admin = { Authorization: 'Bearer t' }
const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const create = (body: object) =>
    request(app).post('/api/content-creators').set(admin).send(body)

describe('Content creators over REST', () => {
    it('creates a creator, omitting absent optional fields', async () => {
        const res = await create({ name: 'Veritasium' })
        expect(res.status, JSON.stringify(res.body)).toBe(201)
        expect(res.body).toEqual({
            id: 1,
            name: 'Veritasium',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
        })
    })

    it('requires a name, and rejects undeclared fields', async () => {
        expect((await create({ name: '  ' })).status).toBe(400)
        expect((await create({})).status).toBe(400)
        expect((await create({ name: 'A', handle: '@a' })).status).toBe(400)
    })

    it('updates the creator in the path; the body must carry an id, as published', async () => {
        const { body: creator } = await create({
            name: 'Veritasium',
            website: 'https://example.com',
        })
        const withoutId = await request(app)
            .put(`/api/content-creators/${creator.id}`)
            .set(admin)
            .send({ description: 'Science' })
        expect(withoutId.status).toBe(400)

        const changed = await request(app)
            .put(`/api/content-creators/${creator.id}`)
            .set(admin)
            .send({ id: 999, description: 'Science' })
        expect(changed.body).toMatchObject({
            id: creator.id,
            description: 'Science',
            website: 'https://example.com',
        })
    })

    it('lists under creators, searching name and description', async () => {
        await create({ name: 'Veritasium', description: 'Science' })
        await create({ name: 'Kurzgesagt', description: 'Animated science' })
        await create({ name: 'Polygon', description: 'Games' })

        const res = await read('/api/content-creators?search=science')
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body.creators.map((c: any) => c.name)).toEqual([
            'Kurzgesagt',
            'Veritasium',
        ])
        expect(res.body.total).toBe(2)
    })

    it('answers a missing creator with 404 "Content creator not found"', async () => {
        const res = await read('/api/content-creators/999')
        expect(res.status).toBe(404)
        expect(res.body.error).toBe('Content creator not found')
    })

    it('deletes a creator', async () => {
        const { body: creator } = await create({ name: 'A' })
        const res = await request(app)
            .delete(`/api/content-creators/${creator.id}`)
            .set(admin)
        expect(res.body).toEqual({ success: true })
    })
})

describe('Content creators over MCP', () => {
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
        expect(t.get('create-content-creator')!.config).toMatchObject({
            title: 'Create ContentCreator',
            description: 'Create a new content creator (admin only)',
        })
        expect(t.get('list-content-creators')!.config).toMatchObject({
            title: 'List ContentCreators',
        })
    })

    it('lists under creators and returns a deleted creator under cc', async () => {
        const t = tools()
        await t.get('create-content-creator')!.handler({ name: 'A' })
        const listed = await t.get('list-content-creators')!.handler({})
        expect(listed.structuredContent).toMatchObject({
            creators: [{ id: 1, name: 'A' }],
            total: 1,
        })
        const deleted = await t
            .get('delete-content-creator')!
            .handler({ id: 1 })
        expect(deleted.structuredContent).toMatchObject({
            message: 'ContentCreator deleted successfully',
            cc: { id: 1, name: 'A' },
        })
    })

    it('reports a missing creator as an error result', async () => {
        const result = await tools()
            .get('get-content-creator')!
            .handler({ id: 9 })
        expect(result).toMatchObject({
            isError: true,
            content: [{ text: 'Error: Content creator not found' }],
        })
    })
})
