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

// Authors served by the factory (#230): the real app, routes, tools, use
// cases and rules over the in-memory repository. These pin the published
// contract the factory reproduces, the names this kind has always used, and
// books published as `{ id, title }` (the shape the contract declares).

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
import type { AuthorRepository } from '../../../src/kinds/authors/domain'
import {
    createMemoryAuthorRepository,
    type MemoryAuthorRepository,
} from '../../../src/kinds/authors/memory-repository'
import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'
import { registerTools } from '../../../src/tools/index'

const NOW = new Date('2026-12-12T10:00:00.000Z')
const clock = () => NOW

let repo: MemoryAuthorRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

function services() {
    const forwarding: AuthorRepository = {
        list: (...a) => repo.list(...a),
        get: (...a) => repo.get(...a),
        create: (...a) => repo.create(...a),
        update: (...a) => repo.update(...a),
        delete: (...a) => repo.delete(...a),
    }
    return createServices({
        books: createMemoryBookRepository(clock),
        clock,
        kinds: { author: forwarding },
    })
}

beforeAll(async () => {
    app = await createHttpApp({ services: services() })
})

beforeEach(() => {
    repo = createMemoryAuthorRepository(clock)
})

const admin = { Authorization: 'Bearer t' }
const read = (path: string) =>
    request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
const create = (body: object) =>
    request(app).post('/api/authors').set(admin).send(body)

describe('Authors over REST', () => {
    it('creates an author, omitting absent optional fields', async () => {
        const res = await create({ name: 'Italo Calvino' })
        expect(res.status, JSON.stringify(res.body)).toBe(201)
        expect(res.body).toEqual({
            id: 1,
            name: 'Italo Calvino',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
        })
    })

    it('keeps the website it has always sent beside the published fields', async () => {
        const res = await create({ name: 'A', website: 'https://a.example' })
        expect(res.body.website).toBe('https://a.example')
    })

    it('requires a name, and rejects undeclared fields', async () => {
        expect((await create({ name: '  ' })).status).toBe(400)
        expect((await create({})).status).toBe(400)
        expect((await create({ name: 'A', born: 1923 })).status).toBe(400)
    })

    it('updates the author in the path, leaving other fields alone', async () => {
        const { body: author } = await create({
            name: 'Calvino',
            bio: 'Novelist',
        })
        const res = await request(app)
            .put(`/api/authors/${author.id}`)
            .set(admin)
            .send({ name: 'Italo Calvino' })
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body).toMatchObject({
            id: author.id,
            name: 'Italo Calvino',
            bio: 'Novelist',
        })
    })

    it('gets an author with their books as { id, title }', async () => {
        const { body: author } = await create({ name: 'Calvino' })
        repo.linkBook(author.id, { id: 7, title: 'Invisible Cities' })
        repo.linkBook(author.id, { id: 3, title: 'If on a winter’s night' })

        const res = await read(`/api/authors/${author.id}`)
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body.books).toEqual([
            { id: 3, title: 'If on a winter’s night' },
            { id: 7, title: 'Invisible Cities' },
        ])
        expect(res.body.bookCount).toBe(2)
    })

    it('lists by name with books, searching name and bio', async () => {
        await create({ name: 'Woolf', bio: 'Modernist' })
        const { body: joyce } = await create({
            name: 'Joyce',
            bio: 'Modernist',
        })
        await create({ name: 'Austen', bio: 'Regency' })
        repo.linkBook(joyce.id, { id: 1, title: 'Ulysses' })

        const res = await read('/api/authors?search=modern')
        expect(res.status, JSON.stringify(res.body)).toBe(200)
        expect(res.body.authors.map((a: any) => a.name)).toEqual([
            'Joyce',
            'Woolf',
        ])
        expect(res.body.authors[0].books).toEqual([{ id: 1, title: 'Ulysses' }])
        expect(res.body.total).toBe(2)
    })

    it('answers a missing author with 404 "Author not found"', async () => {
        const res = await read('/api/authors/999')
        expect(res.status).toBe(404)
        expect(res.body.error).toBe('Author not found')
    })

    it('deletes an author', async () => {
        const { body: author } = await create({ name: 'A' })
        const res = await request(app)
            .delete(`/api/authors/${author.id}`)
            .set(admin)
        expect(res.body).toEqual({ success: true })
        expect((await read(`/api/authors/${author.id}`)).status).toBe(404)
    })
})

describe('Authors over MCP', () => {
    function tools() {
        const registered = new Map<string, { config: any; handler: any }>()
        const server: any = {
            registerTool: (name: string, config: any, handler: any) =>
                registered.set(name, { config, handler }),
        }
        registerTools(server, services())
        return registered
    }

    it('keeps the tool names, titles and descriptions it has always had', () => {
        const t = tools()
        expect(t.get('create-author')!.config).toMatchObject({
            title: 'Create Author',
            description: 'Create a new author (admin only)',
        })
        expect(t.get('get-author')!.config).toMatchObject({
            title: 'Get Author',
            description: 'Get an author by ID with their books (public)',
        })
        expect(t.get('list-authors')!.config).toMatchObject({
            title: 'List Authors',
            description: 'List authors with optional search filter (public)',
        })
    })

    it('gets an author with their books and lists them with a book count', async () => {
        const t = tools()
        await t.get('create-author')!.handler({ name: 'Borges' })
        repo.linkBook(1, { id: 4, title: 'Ficciones' })

        const got = await t.get('get-author')!.handler({ id: 1 })
        expect(got.structuredContent).toMatchObject({
            name: 'Borges',
            books: [{ id: 4, title: 'Ficciones' }],
        })
        const listed = await t.get('list-authors')!.handler({})
        expect(listed.structuredContent).toMatchObject({
            authors: [{ id: 1, bookCount: 1 }],
            total: 1,
            limit: 50,
            offset: 0,
        })
    })

    it('returns a deleted author under author', async () => {
        const t = tools()
        await t.get('create-author')!.handler({ name: 'A' })
        const deleted = await t.get('delete-author')!.handler({ id: 1 })
        expect(deleted.structuredContent).toMatchObject({
            message: 'Author deleted successfully',
            author: { id: 1, name: 'A' },
        })
    })

    it('reports a missing author as an error result', async () => {
        const result = await tools().get('get-author')!.handler({ id: 9 })
        expect(result).toMatchObject({
            isError: true,
            content: [{ text: 'Error: Author not found' }],
        })
    })
})
