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
import { createHttpApp } from '../../src/http/server'
import { createInstagramGraph } from '../../src/integrations/instagram/graph'
import { createMemoryTokenRepository } from '../../src/integrations/token-memory-repository'
import {
    graphFetch,
    ME,
    MEDIA_PAGE,
    REFRESHED,
} from '../integrations/fixtures/instagram'
import { memoryKindRepositories } from '../support/in-memory-composition'

// The Instagram routes (#286) over fixture Graph responses and an in-memory
// token store: the read for the website, the refresh for the schedule, and
// 503 until Instagram is configured.
const NOW = new Date('2026-12-14T12:00:00.000Z')
const clock = () => NOW

async function appWith(configured: boolean) {
    const { fetch } = graphFetch({
        '/v26.0/me': { body: ME },
        '/v26.0/me/media': { body: MEDIA_PAGE },
        '/refresh_access_token': { body: REFRESHED },
    })
    return createHttpApp({
        services: createServices({
            clock,
            kinds: memoryKindRepositories(clock),
            instagram: {
                settings: configured
                    ? { seedToken: 'IGAA-seed', userId: ME.user_id }
                    : null,
                tokens: createMemoryTokenRepository(),
                graph: createInstagramGraph({ fetch }),
            },
        }),
    })
}

let app: Awaited<ReturnType<typeof createHttpApp>>
let unconfigured: Awaited<ReturnType<typeof createHttpApp>>

beforeAll(async () => {
    unconfigured = await appWith(false)
})

beforeEach(async () => {
    app = await appWith(true)
    ;(verifyAccessToken as any).mockReset()
    ;(resolveAppRole as any).mockReset()
})

function as(role: 'admin' | 'user') {
    ;(verifyAccessToken as any).mockResolvedValue({ sub: '3' })
    ;(resolveAppRole as any).mockResolvedValue({
        role,
        isAdmin: role === 'admin',
    })
}

const recent = (query = '') =>
    request(app)
        .get(`/api/instagram/recent${query}`)
        .set('X-Mcp-Api-Key', gatewayKey.value)

describe('GET /api/instagram/recent (#286)', () => {
    it('lists the newest posts with a still image, six by default', async () => {
        const res = await recent()
        expect(res.status).toBe(200)
        expect(res.body.posts).toHaveLength(4)
        expect(res.body.posts[0]).toEqual({
            id: '18000000000000001',
            permalink: 'https://www.instagram.com/p/IMAGE1/',
            mediaType: 'IMAGE',
            imageUrl: MEDIA_PAGE.data[0].media_url,
            alt: 'A dog asleep in a patch of sunlight on a wood floor',
            caption: 'Lily found the one sunny spot',
            takenAt: '2026-12-12T18:04:11.000Z',
        })
    })

    it('takes a limit from 1 to 12', async () => {
        expect((await recent('?limit=2')).body.posts).toHaveLength(2)
        expect((await recent('?limit=0')).status).toBe(400)
        expect((await recent('?limit=13')).status).toBe(400)
    })

    it('needs the gateway key', async () => {
        expect((await request(app).get('/api/instagram/recent')).status).toBe(
            401,
        )
    })

    it('answers 503 until Instagram is configured', async () => {
        const res = await request(unconfigured)
            .get('/api/instagram/recent')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(503)
        expect(res.body.error).toBe('Instagram is not configured')
    })
})

describe('POST /api/admin/instagram/refresh (#286)', () => {
    it("answers the token's state to the gateway key", async () => {
        const res = await request(app)
            .post('/api/admin/instagram/refresh')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(200)
        expect(res.body).toEqual({
            refreshed: false,
            obtainedAt: NOW.toISOString(),
            expiresAt: '2027-02-12T12:00:00.000Z',
            daysLeft: 60,
        })
    })

    it('admits an admin, and refuses anyone else', async () => {
        as('admin')
        expect(
            (
                await request(app)
                    .post('/api/admin/instagram/refresh')
                    .set('Authorization', 'Bearer t')
            ).status,
        ).toBe(200)
        as('user')
        expect(
            (
                await request(app)
                    .post('/api/admin/instagram/refresh')
                    .set('Authorization', 'Bearer t')
            ).status,
        ).toBe(403)
        expect(
            (await request(app).post('/api/admin/instagram/refresh')).status,
        ).toBe(401)
    })

    it('answers 503 until Instagram is configured', async () => {
        const res = await request(unconfigured)
            .post('/api/admin/instagram/refresh')
            .set('X-Mcp-Api-Key', gatewayKey.value)
        expect(res.status).toBe(503)
    })
})
