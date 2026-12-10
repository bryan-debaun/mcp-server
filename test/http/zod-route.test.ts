import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

// Drive JWT verification / role resolution without real JWKS or tokens.
vi.mock('../../src/auth/jwt.js', () => ({
    verifyAccessToken: vi.fn(),
    resolveAppRole: vi.fn(),
}))

import { resolveAppRole, verifyAccessToken } from '../../src/auth/jwt.js'
import { config } from '../../src/config.js'
import { defineRoute, registerZodRoutes } from '../../src/http/zod-route.js'
import { registry } from '../../src/openapi/registry.js'

const mockVerify = verifyAccessToken as unknown as ReturnType<typeof vi.fn>
const mockResolve = resolveAppRole as unknown as ReturnType<typeof vi.fn>

const Item = z.object({ id: z.number(), name: z.string() })

const routes = [
    defineRoute({
        method: 'get',
        path: '/zr/items',
        operationId: 'ZrListItems',
        summary: 'List',
        tags: ['ZrTest'],
        security: [],
        query: z.object({
            limit: z.number().optional(),
            offset: z.number().default(0),
            q: z.string().optional(),
        }),
        success: {
            status: 200,
            description: 'ok',
            schema: z.object({
                limit: z.number().optional(),
                offset: z.number(),
            }),
        },
        handler: async ({ query }) => ({
            limit: query.limit,
            offset: query.offset,
        }),
    }),
    defineRoute({
        method: 'get',
        path: '/zr/items/{id}',
        operationId: 'ZrGetItem',
        summary: 'Get',
        tags: ['ZrTest'],
        security: [],
        params: z.object({ id: z.number() }),
        success: {
            status: 200,
            description: 'ok',
            schema: z.object({ id: z.number() }),
        },
        handler: async ({ params }) => ({ id: params.id }),
    }),
    defineRoute({
        method: 'post',
        path: '/zr/items',
        operationId: 'ZrCreateItem',
        summary: 'Create',
        tags: ['ZrTest'],
        security: [],
        body: {
            schema: z.object({ name: z.string() }).strict(),
            description: 'Item',
        },
        success: { status: 201, description: 'created', schema: Item },
        handler: async ({ body }) => ({ id: 1, name: body.name }),
    }),
    defineRoute({
        method: 'get',
        path: '/zr/bad-response',
        operationId: 'ZrBadResponse',
        summary: 'Returns the wrong shape',
        tags: ['ZrTest'],
        security: [],
        success: { status: 200, description: 'ok', schema: Item },
        handler: async () => ({ id: 'not-a-number' }) as any,
    }),
    defineRoute({
        method: 'get',
        path: '/zr/key',
        operationId: 'ZrApiKey',
        summary: 'api_key',
        tags: ['ZrTest'],
        security: [{ api_key: [] }],
        success: {
            status: 200,
            description: 'ok',
            schema: z.object({ ok: z.boolean() }),
        },
        handler: async () => ({ ok: true }),
    }),
    defineRoute({
        method: 'get',
        path: '/zr/user',
        operationId: 'ZrJwt',
        summary: 'jwt',
        tags: ['ZrTest'],
        security: [{ jwt: [] }],
        success: {
            status: 200,
            description: 'ok',
            schema: z.object({ sub: z.string() }),
        },
        handler: async ({ req }) => ({ sub: (req as any).user.sub }),
    }),
    defineRoute({
        method: 'post',
        path: '/zr/admin',
        operationId: 'ZrAdmin',
        summary: 'jwt + admin',
        tags: ['ZrTest'],
        security: [{ jwt: ['admin'] }],
        body: {
            schema: z.object({ name: z.string() }).strict(),
            description: 'x',
        },
        success: {
            status: 200,
            description: 'ok',
            schema: z.object({ ok: z.boolean() }),
        },
        handler: async () => ({ ok: true }),
    }),
    defineRoute({
        method: 'get',
        path: '/zr/either',
        operationId: 'ZrEither',
        summary: 'api_key OR admin jwt',
        tags: ['ZrTest'],
        security: [{ api_key: [] }, { jwt: ['admin'] }],
        success: {
            status: 200,
            description: 'ok',
            schema: z.object({ ok: z.boolean() }),
        },
        handler: async () => ({ ok: true }),
    }),
]

function makeApp() {
    const app = express()
    app.use(express.json())
    registerZodRoutes(app, routes)
    // Same shape as the global handler in src/http/server.ts.
    app.use((err: any, _req: any, res: any, _next: any) => {
        res.status(err?.status || 500).json({ error: err?.message ?? 'error' })
    })
    return app
}

const app = makeApp()

beforeEach(() => {
    mockVerify.mockReset()
    mockResolve.mockReset()
    ;(config as any).security.mcpApiKey = undefined
})

describe('zod-route: spec registration', () => {
    it('registers every declared route in the OpenAPI registry', () => {
        const ids = registry.definitions
            .filter((d: any) => d.type === 'route')
            .map((d: any) => d.route.operationId)
        expect(ids).toEqual(expect.arrayContaining(['ZrListItems', 'ZrAdmin']))
    })
})

describe('zod-route: query and path coercion', () => {
    it('coerces numeric query strings and applies defaults', async () => {
        const res = await request(app).get('/zr/items?limit=5&q=abc')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ limit: 5, offset: 0 })
    })

    it('accepts decimals and ignores unknown query parameters', async () => {
        const res = await request(app).get('/zr/items?limit=2.5&other=1')
        expect(res.status).toBe(200)
        expect(res.body.limit).toBe(2.5)
    })

    it('rejects a non-numeric query value with 400 { error }', async () => {
        const res = await request(app).get('/zr/items?limit=abc')
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/^Validation failed: query\.limit/)
    })

    it('treats an empty numeric query value as invalid rather than 0', async () => {
        const res = await request(app).get('/zr/items?limit=')
        expect(res.status).toBe(400)
    })

    it('coerces a numeric path parameter', async () => {
        const res = await request(app).get('/zr/items/42')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ id: 42 })
    })

    it('rejects a non-numeric path parameter with 400', async () => {
        const res = await request(app).get('/zr/items/nope')
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/params\.id/)
    })
})

describe('zod-route: body validation', () => {
    it('accepts a valid body and uses the declared success status', async () => {
        const res = await request(app).post('/zr/items').send({ name: 'a' })
        expect(res.status).toBe(201)
        expect(res.body).toEqual({ id: 1, name: 'a' })
    })

    it('rejects a missing required field with 400 { error }', async () => {
        const res = await request(app).post('/zr/items').send({})
        expect(res.status).toBe(400)
        expect(res.body).toEqual({
            error: expect.stringMatching(/^Validation failed: body\.name/),
        })
    })

    it('rejects an extra property (strict body, like TSOA throw-on-extras)', async () => {
        const res = await request(app)
            .post('/zr/items')
            .send({ name: 'a', surprise: true })
        expect(res.status).toBe(400)
        expect(res.body.error).toMatch(/surprise|Unrecognized/i)
    })

    it('rejects a wrongly typed field', async () => {
        const res = await request(app).post('/zr/items').send({ name: 7 })
        expect(res.status).toBe(400)
    })
})

describe('zod-route: response validation (outside production)', () => {
    it('fails the request when the handler result does not match its schema', async () => {
        const res = await request(app).get('/zr/bad-response')
        expect(res.status).toBe(500)
        expect(res.body.error).toMatch(/Response failed schema validation/)
    })
})

describe('zod-route: security api_key', () => {
    it('is open when MCP_API_KEY is not configured', async () => {
        const res = await request(app).get('/zr/key')
        expect(res.status).toBe(200)
    })

    it('rejects a missing key with 401 when MCP_API_KEY is set', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        const res = await request(app).get('/zr/key')
        expect(res.status).toBe(401)
        expect(res.body).toEqual({ error: 'Unauthorized' })
    })

    it('rejects a wrong key with 401', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        const res = await request(app)
            .get('/zr/key')
            .set('X-Mcp-Api-Key', 'nope')
        expect(res.status).toBe(401)
    })

    it('accepts X-Mcp-Api-Key', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        const res = await request(app)
            .get('/zr/key')
            .set('X-Mcp-Api-Key', 'secret')
        expect(res.status).toBe(200)
    })

    it('accepts Authorization: Bearer <key>', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        const res = await request(app)
            .get('/zr/key')
            .set('Authorization', 'Bearer secret')
        expect(res.status).toBe(200)
    })
})

describe('zod-route: security jwt', () => {
    it('rejects a missing token with 401', async () => {
        const res = await request(app).get('/zr/user')
        expect(res.status).toBe(401)
        expect(res.body).toEqual({ error: 'No token provided' })
    })

    it('rejects an invalid token with 401', async () => {
        mockVerify.mockRejectedValueOnce(new Error('bad signature'))
        const res = await request(app)
            .get('/zr/user')
            .set('Authorization', 'Bearer junk')
        expect(res.status).toBe(401)
        expect(res.body).toEqual({ error: 'Invalid or expired token' })
    })

    it('accepts a valid token and exposes the user to the handler', async () => {
        mockVerify.mockResolvedValueOnce({ sub: 'u-1' })
        mockResolve.mockResolvedValueOnce({ role: 'user', isAdmin: false })
        const res = await request(app)
            .get('/zr/user')
            .set('Authorization', 'Bearer good')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ sub: 'u-1' })
    })
})

describe('zod-route: security jwt + admin scope', () => {
    it('rejects a missing token with 401', async () => {
        const res = await request(app).post('/zr/admin').send({ name: 'a' })
        expect(res.status).toBe(401)
    })

    it('rejects a non-admin user with 403', async () => {
        mockVerify.mockResolvedValueOnce({ sub: 'u-1' })
        mockResolve.mockResolvedValueOnce({ role: 'user', isAdmin: false })
        const res = await request(app)
            .post('/zr/admin')
            .set('Authorization', 'Bearer good')
            .send({ name: 'a' })
        expect(res.status).toBe(403)
        expect(res.body).toEqual({ error: 'Insufficient permissions' })
    })

    it('accepts an admin', async () => {
        mockVerify.mockResolvedValueOnce({ sub: 'u-1' })
        mockResolve.mockResolvedValueOnce({ role: 'admin', isAdmin: true })
        const res = await request(app)
            .post('/zr/admin')
            .set('Authorization', 'Bearer good')
            .send({ name: 'a' })
        expect(res.status).toBe(200)
    })

    it('authenticates before validating: a bad body without a token is 401, not 400', async () => {
        const res = await request(app).post('/zr/admin').send({ nope: 1 })
        expect(res.status).toBe(401)
    })

    it('validates after authenticating: a bad body from an admin is 400', async () => {
        mockVerify.mockResolvedValueOnce({ sub: 'u-1' })
        mockResolve.mockResolvedValueOnce({ role: 'admin', isAdmin: true })
        const res = await request(app)
            .post('/zr/admin')
            .set('Authorization', 'Bearer good')
            .send({ nope: 1 })
        expect(res.status).toBe(400)
    })
})

describe('zod-route: alternative security requirements', () => {
    it('passes when any one alternative passes', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        const res = await request(app)
            .get('/zr/either')
            .set('X-Mcp-Api-Key', 'secret')
        expect(res.status).toBe(200)
    })

    it('passes via the second alternative when the first fails', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        mockVerify.mockResolvedValueOnce({ sub: 'u-1' })
        mockResolve.mockResolvedValueOnce({ role: 'admin', isAdmin: true })
        const res = await request(app)
            .get('/zr/either')
            .set('Authorization', 'Bearer good')
        expect(res.status).toBe(200)
    })

    it('fails with the most recent rejection when none pass', async () => {
        ;(config as any).security.mcpApiKey = 'secret'
        const res = await request(app).get('/zr/either')
        expect(res.status).toBe(401)
    })
})
