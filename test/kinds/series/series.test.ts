import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Series served by the factory (#274), and entries placed in them through
// their own kinds: the real app, routes, tools and rules over the in-memory
// repositories. No database, no tool mocks.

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

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createServices } from '../../../src/composition'
import { createHttpApp } from '../../../src/http/server'
import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'
import { createMemorySeriesRepository } from '../../../src/kinds/series/memory-repository'
import { registerTools } from '../../../src/tools/index'

const NOW = new Date('2026-12-13T10:00:00.000Z')
const clock = () => NOW

const services = createServices({
    clock,
    kinds: {
        series: createMemorySeriesRepository(clock),
        book: createMemoryBookRepository(clock),
    },
})
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp({ services })
})

const admin = { Authorization: 'Bearer t' }
const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const post = (path: string, body: object) =>
    request(app).post(path).set(admin).send(body)
const put = (path: string, body: object) =>
    request(app).put(path).set(admin).send(body)

describe('Series over REST', () => {
    it('creates, reads, lists by kind and renames a series', async () => {
        const made = await post('/api/series', {
            kind: 'book',
            title: 'Dungeon Crawler Carl',
            description: 'A LitRPG series',
        })
        expect(made.status, JSON.stringify(made.body)).toBe(201)
        expect(made.body).toEqual({
            id: expect.any(Number),
            kind: 'book',
            title: 'Dungeon Crawler Carl',
            description: 'A LitRPG series',
            rating: null,
            review: null,
            ratedAt: null,
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
        })
        await post('/api/series', { kind: 'videogame', title: 'The Witcher' })

        const books = await read('/api/series?kind=book')
        expect(books.status).toBe(200)
        expect(books.body).toMatchObject({ total: 1, count: 1 })
        expect(books.body.series.map((s: any) => s.title)).toEqual([
            'Dungeon Crawler Carl',
        ])

        const renamed = await put(`/api/series/${made.body.id}`, {
            title: 'DCC',
        })
        expect(renamed.status).toBe(200)
        expect(renamed.body).toMatchObject({ kind: 'book', title: 'DCC' })
    })

    it('refuses an unknown kind, a duplicate title, and a change of kind', async () => {
        expect(
            (await post('/api/series', { kind: 'author', title: 'X' })).status,
        ).toBe(400)
        await post('/api/series', { kind: 'movie', title: 'Blade Runner' })
        const dup = await post('/api/series', {
            kind: 'movie',
            title: 'Blade Runner',
        })
        expect(dup.status).toBe(400)
        expect(dup.body.error).toMatch(/already exists/)
        const made = await post('/api/series', { kind: 'movie', title: 'Dune' })
        // Strict body: `kind` isn't an update field.
        expect(
            (await put(`/api/series/${made.body.id}`, { kind: 'book' })).status,
        ).toBe(400)
    })
})

describe('Entries placed in a series', () => {
    it("places books through their own routes and lists the series' books in order", async () => {
        const { body: series } = await post('/api/series', {
            kind: 'book',
            title: 'Mistborn',
        })
        const add = (title: string, placement: object) =>
            post('/api/books', { title, ...placement })
        const third = await add('The Hero of Ages', {
            seriesId: series.id,
            seriesPosition: 3,
        })
        expect(third.status, JSON.stringify(third.body)).toBe(201)
        expect(third.body).toMatchObject({
            seriesId: series.id,
            seriesPosition: 3,
        })
        await add('Secret History', { seriesId: series.id })
        await add('The Final Empire', {
            seriesId: series.id,
            seriesPosition: 1,
        })
        const loose = await add('Elantris', {})
        expect(loose.body).not.toHaveProperty('seriesId')

        const listed = await read(`/api/books?seriesId=${series.id}`)
        expect(listed.body.books.map((b: any) => b.title)).toEqual([
            'The Final Empire',
            'The Hero of Ages',
            'Secret History',
        ])

        const taken = await add('Impostor', {
            seriesId: series.id,
            seriesPosition: 1,
        })
        expect(taken.status).toBe(400)
        expect(taken.body.error).toMatch(/position in the series is taken/)

        const noSeries = await add('Orphan', { seriesPosition: 2 })
        expect(noSeries.status).toBe(400)
        expect(noSeries.body.error).toMatch(/give a seriesId too/)

        const out = await put(`/api/books/${third.body.id}`, { seriesId: null })
        expect(out.status).toBe(200)
        expect(out.body).not.toHaveProperty('seriesId')
        expect(out.body).not.toHaveProperty('seriesPosition')
    })

    it('does the same through the MCP tools', async () => {
        const server = new McpServer({ name: 'series-test', version: '0.0.0' })
        registerTools(server, services)
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
        const client = new Client({ name: 'series-test', version: '0.0.0' })
        await Promise.all([
            server.connect(serverSide),
            client.connect(clientSide),
        ])
        const call = async (name: string, args: object) =>
            (await client.callTool({ name, arguments: args as any }))
                .structuredContent as any

        const series = await call('create-series', {
            kind: 'book',
            title: 'The Stormlight Archive',
        })
        const book = await call('create-book', {
            title: 'The Way of Kings',
            seriesId: series.id,
            seriesPosition: 1,
        })
        expect(book).toMatchObject({ seriesId: series.id, seriesPosition: 1 })
        const listed = await call('list-books', { seriesId: series.id })
        expect(listed).toMatchObject({ count: 1 })
        expect(await call('get-series', { id: series.id })).toMatchObject({
            title: 'The Stormlight Archive',
        })
    })
})
