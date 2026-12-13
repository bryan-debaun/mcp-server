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
import type { ArticleRepository } from '../../src/domain/publishing/article-repository'
import { createHttpApp } from '../../src/http/server'
import { createMemoryArticleRepository } from '../../src/publishing/articles/memory-repository'

// The article routes (#219), Zod-first over the article use cases (#243)
// and an in-memory store: the contract the TSOA controller published,
// including the admin-only draft views (#120).
const NOW = new Date('2026-12-12T20:00:00.000Z')
const clock = () => NOW

let articles: ArticleRepository
let app: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    app = await createHttpApp({
        services: createServices({
            clock,
            articles: {
                list: (...a) => articles.list(...a),
                getBySlug: (...a) => articles.getBySlug(...a),
                create: (...a) => articles.create(...a),
                update: (...a) => articles.update(...a),
                delete: (...a) => articles.delete(...a),
            },
        }),
    })
})

beforeEach(() => {
    articles = createMemoryArticleRepository(clock)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function asAdmin() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'admin', isAdmin: true })
}

function asReader() {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '4' })
    ;(resolveAppRole as any).mockResolvedValue({ role: 'user', isAdmin: false })
}

/** A gateway-key read; `bearer` adds a JWT, as the website's admin does. */
const read = (path: string, bearer?: string) => {
    const req = request(app).get(path).set('X-Mcp-Api-Key', gatewayKey.value)
    return bearer ? req.set('Authorization', `Bearer ${bearer}`) : req
}
const write = (method: 'post' | 'put' | 'delete', path: string) => {
    asAdmin()
    return request(app)[method](path).set('Authorization', 'Bearer t')
}

const essay = { slug: 'cptsd', title: 'On CPTSD', body: '# Notes' }

async function create(body: object = essay) {
    const res = await write('post', '/api/articles').send(body)
    expect(res.status).toBe(201)
    return res.body
}

async function seed() {
    await create({ ...essay, slug: 'draft' })
    await create({
        ...essay,
        slug: 'pub',
        status: 'published',
        tags: ['health'],
    })
}

const slugsOf = (res: request.Response) =>
    res.body.articles.map((a: { slug: string }) => a.slug)

describe('Article routes (#219, #243)', () => {
    it('POST /api/articles creates a draft; an admin reads it back', async () => {
        const article = await create({ ...essay, summary: 'Short' })
        expect(article).toEqual({
            id: 1,
            ...essay,
            summary: 'Short',
            status: 'draft',
            tags: [],
            publishedAt: null,
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
        })
        asAdmin()
        const got = await read('/api/articles/cptsd?status=all', 't')
        expect(got.status).toBe(200)
        expect(got.body).toEqual(article)
    })

    it('POST stamps publishedAt when publishing without a date', async () => {
        const article = await create({ ...essay, status: 'published' })
        expect(article.publishedAt).toBe(NOW.toISOString())
    })

    it('POST refuses a missing field, an empty one, an unknown one, or a taken slug', async () => {
        const { body: _b, ...noBody } = essay
        expect((await write('post', '/api/articles').send(noBody)).status).toBe(
            400,
        )
        const empty = await write('post', '/api/articles').send({
            ...essay,
            title: '',
        })
        expect(empty.status).toBe(400)
        expect(empty.body.error).toMatch(/title is required/)
        expect(
            (await write('post', '/api/articles').send({ ...essay, extra: 1 }))
                .status,
        ).toBe(400)
        await create()
        const taken = await write('post', '/api/articles').send(essay)
        expect(taken.status).toBe(400)
        expect(taken.body.error).toMatch(/slug already exists/)
    })

    it('writes need an admin; reads need the gateway key', async () => {
        expect(
            (await request(app).post('/api/articles').send(essay)).status,
        ).toBe(401)
        expect((await request(app).get('/api/articles')).status).toBe(401)
    })
})

describe('Article reads: drafts are for admins only (#120)', () => {
    beforeEach(seed)

    it('lists published only by default, with limit and offset', async () => {
        const res = await read('/api/articles')
        expect(res.status).toBe(200)
        expect(slugsOf(res)).toEqual(['pub'])
        expect(res.body).toMatchObject({ total: 1, limit: 50, offset: 0 })
    })

    it('ignores status=all without a JWT', async () => {
        expect(slugsOf(await read('/api/articles?status=all'))).toEqual(['pub'])
    })

    it('shows an admin published only, unless drafts are asked for', async () => {
        asAdmin()
        expect(slugsOf(await read('/api/articles', 't'))).toEqual(['pub'])
    })

    it('ignores status=all for a signed-in non-admin', async () => {
        asReader()
        expect(slugsOf(await read('/api/articles?status=all', 't'))).toEqual([
            'pub',
        ])
    })

    it('honours status=all and status=draft for an admin', async () => {
        asAdmin()
        expect(slugsOf(await read('/api/articles?status=all', 't'))).toEqual([
            'draft',
            'pub',
        ])
        expect(slugsOf(await read('/api/articles?status=draft', 't'))).toEqual([
            'draft',
        ])
    })

    it('filters by tag and search, and pages', async () => {
        expect(slugsOf(await read('/api/articles?tag=health'))).toEqual(['pub'])
        expect(slugsOf(await read('/api/articles?search=cptsd'))).toEqual([
            'pub',
        ])
        expect(slugsOf(await read('/api/articles?offset=1'))).toEqual([])
    })

    it('refuses an unknown status', async () => {
        expect((await read('/api/articles?status=secret')).status).toBe(400)
    })

    it('GET by slug 404s a hidden draft for a non-admin', async () => {
        const hidden = await read('/api/articles/draft?status=draft')
        expect(hidden.status).toBe(404)
        expect(hidden.body.error).toBe('Article not found')
        asReader()
        expect((await read('/api/articles/draft?status=all', 't')).status).toBe(
            404,
        )
    })

    it('GET by slug shows a draft to an admin who asks', async () => {
        asAdmin()
        const res = await read('/api/articles/draft?status=draft', 't')
        expect(res.status).toBe(200)
        expect(res.body.slug).toBe('draft')
    })

    it('GET by slug 404s a missing article', async () => {
        expect((await read('/api/articles/nope')).status).toBe(404)
    })
})

describe('Article writes', () => {
    beforeEach(seed)

    it('PUT updates the given fields and renames', async () => {
        const res = await write('put', '/api/articles/draft').send({
            title: 'Renamed',
            newSlug: 'renamed',
            status: 'published',
            publishedAt: '2026-12-01T00:00:00.000Z',
        })
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({
            slug: 'renamed',
            title: 'Renamed',
            body: '# Notes',
            status: 'published',
            publishedAt: '2026-12-01T00:00:00.000Z',
        })
        expect((await read('/api/articles/renamed')).status).toBe(200)
    })

    it('PUT answers 404 for a missing slug and 400 for a taken one', async () => {
        expect(
            (await write('put', '/api/articles/nope').send({ title: 'x' }))
                .status,
        ).toBe(404)
        const taken = await write('put', '/api/articles/draft').send({
            newSlug: 'pub',
        })
        expect(taken.status).toBe(400)
        expect(taken.body.error).toMatch(/slug already exists/)
    })

    it('DELETE removes the article', async () => {
        const res = await write('delete', '/api/articles/pub')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ success: true })
        expect((await read('/api/articles/pub')).status).toBe(404)
        expect((await write('delete', '/api/articles/pub')).status).toBe(404)
    })
})
